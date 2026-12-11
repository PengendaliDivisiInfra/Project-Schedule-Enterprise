// lib/services/purchase-order-service.ts
import { supabase } from '../supabase';
import type { Vendor, PurchaseOrder, POItem } from '@/types/purchase-order';
import { validatePoBudgetLock } from '@/lib/services/budget-control.service';
import { assertVendorCompliantForPo } from '@/lib/services/vendor-compliance.service';

// ==========================================
// --- VENDOR SERVICE ---
// ==========================================
export async function getVendors(projectId: string): Promise<Vendor[]> {
  let { data, error } = await supabase
    .from('vendors')
    .select('*')
    .or(`project_id.is.null,is_centralized.eq.true,project_id.eq.${projectId}`)
    .eq('is_active', true)
    .order('name');

  if (error && (error.code === '42703' || String(error.message || '').includes('is_centralized'))) {
    const fallback = await supabase
      .from('vendors')
      .select('*')
      .eq('project_id', projectId)
      .eq('is_active', true)
      .order('name');
    data = fallback.data;
    error = fallback.error;
  }

  if (error) throw new Error(error.message);
  return (data || []) as Vendor[];
}

export async function createVendor(payload: Partial<Vendor>): Promise<Vendor> {
  const { data, error } = await supabase
    .from('vendors')
    .insert(payload)
    .select()
    .single();
    
  if (error) throw new Error(error.message);
  return data;
}

// ==========================================
// --- PURCHASE ORDER SERVICE ---
// ==========================================
export async function getPurchaseOrders(projectId: string): Promise<PurchaseOrder[]> {
  const { data, error } = await supabase
    .from('purchase_orders')
    .select(`
      *,
      vendor:vendors(name),
      items:purchase_order_items(
        id,
        hsd_id,
        ordered_qty, 
        received_qty, 
        unit_price,
        master_hsd(nama_item, satuan)
      )
    `)
    .eq('project_id', projectId)
    .neq('status', 'Void')
    .order('created_at', { ascending: false });
  
  if (error) throw new Error(error.message);
  return data;
}

async function ensureHsdExists(item: POItem): Promise<string> {
  if (!item.is_manual && item.hsd_id) return item.hsd_id;

  const { data: newHsd, error } = await supabase
    .from('master_hsd')
    .insert({
      nama_item: item.manual_name || 'Material Manual',
      satuan: item.manual_unit || 'Unit',
      harga_dasar: item.unit_price,
      tipe: 'bahan',
      is_ahsp: false, // <-- Input manual otomatis bukan AHSP
      kategori_akun: item.kategori_akun || 'Material Utama' // <-- Simpan kategori
    })
    .select('id')
    .single();

  if (error) throw new Error(`Gagal membuat material baru: ${error.message}`);
  return newHsd.id;
}

export async function createPurchaseOrder(poHeader: Partial<PurchaseOrder>, items: POItem[]) {
  // Enterprise Compliance Guard: blokir otomatis PO ke vendor Blacklist atau PKP/Legalitas kedaluwarsa
  if (poHeader.vendor_id) {
    await assertVendorCompliantForPo(poHeader.vendor_id);
  }

  // Enterprise Hard-Stop & Pessimistic Lock (SELECT ... FOR UPDATE) sebelum PO mengunci komitmen anggaran
  let approvalMeta: Record<string, any> = {};
  if (poHeader.project_id && Number(poHeader.grand_total || 0) > 0) {
    const lockRes = await validatePoBudgetLock(
      poHeader.project_id,
      poHeader.wbs_code || null,
      Number(poHeader.grand_total || 0),
      'Material'
    );
    approvalMeta = {
      approval_chain: lockRes.approval_chain,
      required_approval_steps: lockRes.required_approval_steps,
    };
  }

  let { data: po, error: poError } = await supabase
    .from('purchase_orders')
    .insert({ ...poHeader, ...approvalMeta })
    .select()
    .single();

  if (poError && poError.code === '42703') {
    const { wbs_code: _w, approval_chain: _c, required_approval_steps: _s, ...legacyHeader } = poHeader as any;
    const retry = await supabase.from('purchase_orders').insert(legacyHeader).select().single();
    po = retry.data;
    poError = retry.error;
  }

  if (poError) throw new Error(poError.message);

  const processedItems: any[] = [];
  for (const item of items) {
    const validHsdId = await ensureHsdExists(item);
    processedItems.push({
      po_id: po.id,
      hsd_id: validHsdId,
      ordered_qty: item.ordered_qty,
      received_qty: item.received_qty,
      unit_price: item.unit_price,
      total_price: item.total_price
    });
  }

  const { error: itemError } = await supabase
    .from('purchase_order_items')
    .insert(processedItems);

  if (itemError) throw new Error(itemError.message);
  return po;
}

export async function updatePurchaseOrder(poId: string, poHeader: Partial<PurchaseOrder>, items: POItem[]) {
  // Enterprise Guard: cegah penghapusan/reset received_qty jika PO sudah memiliki penerimaan barang (GRN)
  const { data: existingItems, error: fetchErr } = await supabase
    .from('purchase_order_items')
    .select('id, hsd_id, received_qty')
    .eq('po_id', poId);

  if (fetchErr) throw new Error(fetchErr.message);

  const hasGoodsReceipt = (existingItems || []).some((it: any) => Number(it.received_qty || 0) > 0);
  if (hasGoodsReceipt) {
    throw new Error(
      'PO ini sudah memiliki penerimaan barang (GRN). Untuk menjaga keakuratan Neraca & jejak audit, item PO tidak dapat ditimpa ulang. Buat PO tambahan untuk kebutuhan baru.'
    );
  }

  const { error: poError } = await supabase
    .from('purchase_orders')
    .update(poHeader)
    .eq('id', poId);

  if (poError) throw new Error(poError.message);

  const { error: deleteError } = await supabase
    .from('purchase_order_items')
    .delete()
    .eq('po_id', poId);

  if (deleteError) throw new Error(deleteError.message);

  const processedItems: any[] = [];
  for (const item of items) {
    const validHsdId = await ensureHsdExists(item);
    processedItems.push({
      po_id: poId,
      hsd_id: validHsdId,
      ordered_qty: item.ordered_qty,
      received_qty: Number(item.received_qty) || 0,
      unit_price: item.unit_price,
      total_price: item.total_price
    });
  }

  const { error: itemError } = await supabase
    .from('purchase_order_items')
    .insert(processedItems);

  if (itemError) throw new Error(itemError.message);
}

export async function deletePurchaseOrder(poId: string) {
  // ABSOLUTE RULE #2: Soft Void (dilarang Hard Delete) + proteksi terhadap PO yang sudah dibayar / diterima
  const [{ data: po, error: poErr }, { data: poItems, error: itemsErr }] = await Promise.all([
    supabase.from('purchase_orders').select('id, paid_amount, status').eq('id', poId).single(),
    supabase.from('purchase_order_items').select('received_qty').eq('po_id', poId),
  ]);

  if (poErr || !po) throw new Error(poErr?.message || 'PO tidak ditemukan.');
  if (itemsErr) throw new Error(itemsErr.message);

  if (Number(po.paid_amount || 0) > 0) {
    throw new Error('PO yang sudah dibayar tidak dapat dibatalkan langsung. Batalkan (VOID) pembayaran PO terlebih dahulu.');
  }

  const hasReceipt = (poItems || []).some((it: any) => Number(it.received_qty || 0) > 0);
  if (hasReceipt) {
    throw new Error('PO yang sudah memiliki penerimaan barang (GRN) tidak dapat dibatalkan.');
  }

  const { error } = await supabase
    .from('purchase_orders')
    .update({ status: 'Void' })
    .eq('id', poId);

  if (error) throw new Error(error.message);
}

// ==========================================
// --- GOODS RECEIPT (PENERIMAAN BARANG) ---
// ==========================================
export interface GrnEvidencePayload {
  suratJalanUrl?: string | null;
  gpsLatitude?: number | null;
  gpsLongitude?: number | null;
  gpsAccuracy?: number | null;
  capturedAt?: string | null;
}

export async function receiveGoods(
  poId: string, 
  poItemId: string, 
  receivedQty: number, 
  doNumber: string, 
  notes: string,
  projectId: string,
  evidence?: GrnEvidencePayload
) {
  const baseGrn = {
    po_item_id: poItemId,
    received_qty: receivedQty,
    do_number: doNumber,
    notes: notes,
    received_date: new Date().toISOString().split('T')[0]
  };

  let { error: grError } = await supabase.from('goods_receipts').insert({
    ...baseGrn,
    surat_jalan_url: evidence?.suratJalanUrl || null,
    gps_latitude: evidence?.gpsLatitude ?? null,
    gps_longitude: evidence?.gpsLongitude ?? null,
    gps_accuracy: evidence?.gpsAccuracy ?? null,
    captured_at: evidence?.capturedAt || new Date().toISOString(),
  });

  // Fallback aman bila migrasi SQL 05 belum dieksekusi
  if (grError && grError.code === '42703') {
    const retry = await supabase.from('goods_receipts').insert(baseGrn);
    grError = retry.error;
  }
  if (grError) throw new Error(grError.message);

  const { data: currentItem } = await supabase
    .from('purchase_order_items')
    .select('received_qty')
    .eq('id', poItemId)
    .maybeSingle();
    
  const newReceivedQty = (currentItem?.received_qty || 0) + receivedQty;
  
  const { error: updateItemError } = await supabase
    .from('purchase_order_items')
    .update({ received_qty: newReceivedQty })
    .eq('id', poItemId);
  
  if (updateItemError) throw new Error(updateItemError.message);

  const { data: itemData } = await supabase
    .from('purchase_order_items')
    .select('hsd_id')
    .eq('id', poItemId)
    .maybeSingle();

  if (itemData?.hsd_id) {
    let { data: inv } = await supabase
      .from('inventory_materials')
      .select('id')
      .eq('project_id', projectId)
      .eq('hsd_id', itemData.hsd_id)
      .maybeSingle();
    
    if (!inv) {
      const { data: newInv } = await supabase
        .from('inventory_materials')
        .insert({ project_id: projectId, hsd_id: itemData.hsd_id, stok_on_hand: 0 })
        .select('id')
        .single();
      inv = newInv;
    }

    if (inv) {
      await supabase.from('inventory_transactions').insert({
        inventory_id: inv.id,
        type: 'IN',
        quantity: receivedQty,
        reference: doNumber || 'Penerimaan PO',
        notes: `Penerimaan PO ID: ${poId}`
      });
    }
  }

  const { data: allItems } = await supabase
    .from('purchase_order_items')
    .select('ordered_qty, received_qty')
    .eq('po_id', poId);
  
  if (allItems) {
    const isCompleted = allItems.every(item => item.received_qty >= item.ordered_qty);
    const isPartial = allItems.some(item => item.received_qty > 0) && !isCompleted;
    const newStatus = isCompleted ? 'Completed' : (isPartial ? 'Partial' : 'Ordered');
    
    await supabase.from('purchase_orders').update({ status: newStatus }).eq('id', poId);
  }
}

// ==========================================
// --- PEMBAYARAN PO (CASH FLOW INTEGRATION) ---
// ==========================================
export async function recordPOPayment(
  poId: string, 
  projectId: string, 
  paymentAmount: number, 
  paymentMethod: string,
  paymentDate: string,
  poNumber: string,
  currentPaidAmount: number,
  grandTotal: number,
  kategoriAkun: string = 'Material'
) {
  const newPaidAmount = currentPaidAmount + paymentAmount;
  
  let newStatus: 'Paid' | 'Partially Paid' | 'Unpaid' = 'Unpaid';
  if (newPaidAmount >= grandTotal) {
    newStatus = 'Paid';
  } else if (newPaidAmount > 0) {
    newStatus = 'Partially Paid';
  }

  const { error: updateError } = await supabase
    .from('purchase_orders')
    .update({ 
      payment_status: newStatus,
      paid_amount: newPaidAmount,
      payment_date: newStatus === 'Paid' ? paymentDate : null
    })
    .eq('id', poId);

  if (updateError) throw new Error(updateError.message);

    const cashCategory = kategoriAkun === 'Alat Bantu' || kategoriAkun === 'Consumables' 
    ? 'Overhead Proyek' 
    : 'Material';


  const { error: cashError } = await supabase
    .from('cash_flows')
    .insert({
      project_id: projectId,
      transaction_date: paymentDate,
      type: 'OUT', 
      category: cashCategory,
      amount: paymentAmount,
      payment_method: paymentMethod,
      description: `Pembayaran PO: ${poNumber} (${newStatus})`,
      reference_id: poId,
      vendor_or_ref: 'Purchase Order',
      approval_status: 'Approved'
    });

  if (cashError) throw new Error(`Gagal mencatat arus kas: ${cashError.message}`);
}

// ==========================================
// --- PEMBATALAN PEMBAYARAN (VOID PAYMENT) ---
// ==========================================
export async function voidPOPayment(poId: string, projectId: string, totalPaidAmount: number, poNumber: string) {
  if (totalPaidAmount <= 0) throw new Error("Tidak ada nominal pembayaran yang bisa dibatalkan.");

  const now = new Date().toISOString();

  const { error: updateError } = await supabase
    .from('purchase_orders')
    .update({ 
      payment_status: 'Unpaid',
      paid_amount: 0,
      payment_date: null
    })
    .eq('id', poId);

  if (updateError) throw new Error(updateError.message);

  // Batalkan (VOID) catatan kas keluar (OUT) asli agar KPI Total Kas Masuk tidak menggelembung semu
  const { error: cashError } = await supabase
    .from('cash_flows')
    .update({
      is_deleted: true,
      is_void: true,
      voided_at: now,
      void_reason: `[PEMBATALAN] Pembayaran PO: ${poNumber}`,
    })
    .eq('project_id', projectId)
    .eq('reference_id', poId)
    .eq('vendor_or_ref', 'Purchase Order')
    .eq('type', 'OUT')
    .is('voided_at', null);

  if (cashError) throw new Error(`Gagal membatalkan arus kas PO: ${cashError.message}`);
}