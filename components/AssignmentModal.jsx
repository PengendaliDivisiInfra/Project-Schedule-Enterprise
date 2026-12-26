'use client';
import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { Loader2, AlertTriangle } from 'lucide-react';

export default function AssignmentModal({ isOpen, onClose, ahspId, projectId = null, onRefresh }) {
  const [activeTab, setActiveTab] = useState('existing');
  const [hsdList, setHsdList] = useState([]);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  const [formData, setFormData] = useState({
    tipe: 'Bahan', 
    kode: '',
    nama_item: '', 
    satuan: 'Unit',
    harga_dasar: 0, 
    koefisien: 1
  });

  const [selectedHsdId, setSelectedHsdId] = useState('');
  const [selectedKoefisien, setSelectedKoefisien] = useState(1);

  // Fetch Master HSD setiap modal dibuka
  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      const fetchHsd = async () => {
        const { data } = await supabase.from('master_hsd').select('*').order('nama_item');
        if (data) setHsdList(data);
      };
      fetchHsd();
    }
  }, [isOpen]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!ahspId) {
      setErrorMsg("ID AHSP tidak ditemukan. Pastikan Anda memilih AHSP terlebih dahulu.");
      return;
    }
    setErrorMsg(null);
    setIsSaving(true);

    let createdNewHsdId = null;

    try {
      let finalHsdId = selectedHsdId;
      const targetKoef = activeTab === 'new' ? Number(formData.koefisien) : Number(selectedKoefisien);
      if (!Number.isFinite(targetKoef) || targetKoef <= 0) {
        throw new Error('Koefisien harus berupa angka lebih besar dari 0.');
      }

      // JIKA TAB "INPUT BARU" DIPILIH — Cegah duplikat Master HSD
      if (activeTab === 'new') {
        const cleanName = String(formData.nama_item || '').trim();
        const cleanSatuan = String(formData.satuan || 'Unit').trim();
        const cleanTipe = String(formData.tipe || 'Bahan').trim();
        const cleanHarga = Number(formData.harga_dasar) || 0;

        if (!cleanName) throw new Error('Nama item HSD wajib diisi.');

        const existingMatch = hsdList.find(
          (h) =>
            String(h?.tipe || '').trim().toLowerCase() === cleanTipe.toLowerCase() &&
            String(h?.nama_item || '').trim().toLowerCase() === cleanName.toLowerCase() &&
            String(h?.satuan || '').trim().toLowerCase() === cleanSatuan.toLowerCase()
        );

        if (existingMatch?.id) {
          finalHsdId = existingMatch.id;
        } else {
          const payloadHsd = {
            tipe: cleanTipe,
            kode: String(formData.kode || '').trim() || null,
            nama_item: cleanName,
            satuan: cleanSatuan,
            harga_dasar: cleanHarga,
          };

          const { data: newHsd, error: errHsd } = await supabase
            .from('master_hsd')
            .insert([payloadHsd])
            .select()
            .maybeSingle();

          if (errHsd || !newHsd?.id) {
            throw new Error('Gagal simpan ke Master HSD: ' + (errHsd?.message || 'Data tidak kembali'));
          }
          finalHsdId = newHsd.id;
          createdNewHsdId = newHsd.id;
        }
      }

      if (!finalHsdId) {
        throw new Error('Pilih komponen HSD terlebih dahulu.');
      }

      // Cek apakah komponen HSD yang sama sudah ada pada AHSP ini -> update koefisien agar tidak ganda
      const { data: existingDetail } = await supabase
        .from('ahsp_details')
        .select('id')
        .eq('ahsp_template_id', ahspId)
        .eq('hsd_id', finalHsdId)
        .maybeSingle();

      if (existingDetail?.id) {
        const { error: errUpd } = await supabase
          .from('ahsp_details')
          .update({ koefisien: targetKoef })
          .eq('id', existingDetail.id);
        if (errUpd) throw new Error('Gagal memperbarui Detail AHSP: ' + errUpd.message);
      } else {
        const payloadDetail = {
          ahsp_template_id: ahspId,
          hsd_id: finalHsdId,
          koefisien: targetKoef,
        };

        const { error: errDetail } = await supabase
          .from('ahsp_details')
          .insert([payloadDetail]);

        if (errDetail) {
          // Rollback HSD baru jika insert ke ahsp_details gagal (mencegah yatim/duplikat di master_hsd)
          if (createdNewHsdId) {
            try {
              await supabase.from('master_hsd').delete().eq('id', createdNewHsdId);
            } catch {
              // Abaikan error rollback sekunder
            }
          }
          throw new Error('Gagal simpan ke Detail AHSP: ' + errDetail.message);
        }
      }

      // Sinkronkan ulang harga AHSP & biaya WBS secara otomatis (non-blocking)
      if (projectId) {
        try {
          const { data: sess } = await supabase.auth.getSession();
          const hdrs = { 'Content-Type': 'application/json' };
          if (sess?.session?.access_token) hdrs.Authorization = `Bearer ${sess.session.access_token}`;
          await fetch('/api/hsd/rebuild', {
            method: 'POST',
            headers: hdrs,
            body: JSON.stringify({ project_id: projectId }),
          });
        } catch {
          // Non-blocking
        }
      }

      // SUKSES
      onRefresh();
      onClose();
      
    } catch (error) {
      setErrorMsg(error.message);
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fade-in">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-scale-in">
        
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
          <h2 className="text-lg font-bold text-slate-800">Tambah Komponen AHSP</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 text-xl font-bold">&times;</button>
        </div>

        <div className="flex border-b border-slate-200 bg-white">
          <button type="button" onClick={() => setActiveTab('existing')} className={`flex-1 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'existing' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>Pilih dari Master HSD</button>
          <button type="button" onClick={() => setActiveTab('new')} className={`flex-1 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'new' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>+ Input HSD Baru</button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-4">
          
          {activeTab === 'existing' && (
            <>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Pilih Komponen (HSD)</label>
                <select required value={selectedHsdId} onChange={e => setSelectedHsdId(e.target.value)} className="w-full border border-slate-300 p-2 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white">
                  <option value="" disabled>-- Pilih Komponen --</option>
                  {hsdList.map(hsd => (
                    <option key={hsd.id} value={hsd.id}>
                      [{hsd.tipe}] {hsd.nama_item} - Rp {Number(hsd.harga_dasar).toLocaleString('id-ID')} / {hsd.satuan}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Koefisien (Kuantitas)</label>
                <input required type="number" step="any" value={selectedKoefisien} onChange={e => setSelectedKoefisien(e.target.value)} className="w-full border border-slate-300 p-2 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none" onFocus={(e) => e.target.select()} />
              </div>
            </>
          )}

          {activeTab === 'new' && (
            <>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Jenis Komponen</label>
                  <select value={formData.tipe} onChange={e => setFormData({...formData, tipe: e.target.value})} className="w-full border border-slate-300 p-2 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white">
                    <option value="Bahan">Bahan / Material</option>
                    <option value="Upah">Upah / Tenaga Kerja</option>
                    <option value="Alat">Peralatan / Sewa Alat</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Kode HSD</label>
                  <input type="text" value={formData.kode || ''} onChange={e => setFormData({...formData, kode: e.target.value})} placeholder="cth: M.01" className="w-full border border-slate-300 p-2 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Nama Item</label>
                  <input required type="text" value={formData.nama_item} onChange={e => setFormData({...formData, nama_item: e.target.value})} className="w-full border border-slate-300 p-2 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Satuan</label>
                  <select required value={formData.satuan} onChange={e => setFormData({...formData, satuan: e.target.value})} className="w-full border border-slate-300 p-2 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white">
                    <option value="" disabled>-- Pilih Satuan --</option>
                    <option value="Unit">Unit</option>
                    <option value="LS">LS (Lump Sum)</option>
                    <option value="M3">M3 (Kubik)</option>
                    <option value="M2">M2 (Persegi)</option>
                    <option value="M1">M1 (Meter Lari)</option>
                    <option value="Kg">Kg (Kilogram)</option>
                    <option value="Ton">Ton</option>
                    <option value="Zak">Zak</option>
                    <option value="Liter">Liter</option>
                    <option value="OH">OH (Orang Hari)</option>
                    <option value="Jam">Jam</option>
                    <option value="Hari">Hari</option>
                    <option value="Buah">Buah</option>
                    <option value="Set">Set</option>
                    <option value="Batang">Batang</option>
                    <option value="Lembar">Lembar</option>
                    <option value="Roll">Roll</option>
                    <option value="Titik">Titik</option>
                    <option value="Paket">Paket</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Harga Satuan (Rp)</label>
                  <input required type="number" value={formData.harga_dasar} onChange={e => setFormData({...formData, harga_dasar: Number(e.target.value)})} className="w-full border border-slate-300 p-2 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none" onFocus={(e) => e.target.select()} />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Koefisien (Kuantitas)</label>
                <input required type="number" step="any" value={formData.koefisien} onChange={e => setFormData({...formData, koefisien: e.target.value})} className="w-full border border-slate-300 p-2 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none" onFocus={(e) => e.target.select()} />
              </div>
            </>
          )}

          {errorMsg && (
              <div className="bg-red-50 border border-red-200 text-red-600 text-sm p-3 rounded-lg flex items-start gap-2 mb-4">
                <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
            <div className="flex justify-end gap-3 pt-4 border-t border-slate-100 mt-6">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-bold text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors">Batal</button>
            <button type="submit" disabled={isSaving} className={`px-6 py-2 text-sm font-bold text-white rounded-lg shadow-md transition-all flex items-center gap-2 ${isSaving ? 'bg-blue-400 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700'}`}>
              {isSaving ? <><Loader2 size={16} className="animate-spin" /> Menyimpan...</> : 'Tambahkan ke AHSP'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}