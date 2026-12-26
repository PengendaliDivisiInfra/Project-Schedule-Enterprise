'use client';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import LoadingSpinner from '../../components/LoadingSpinner';
import { SkeletonLoader } from '@/components/ui/SkeletonLoader';
import { saveToCache, getFromCache } from '../../lib/utils/cache'; // IMPORT CACHE
import { useProject } from '../../context/ProjectContext';
import { AlertTriangle, Loader2, RefreshCw, Plus, Edit, X, Save, CheckCircle2, Search, Trash2 } from 'lucide-react';

export default function HsdPage() {
  const { activeProjectId } = useProject();
  const [hsdList, setHsdList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState({ tipe: 'Upah', kode: '', nama_item: '', satuan: 'Unit', harga_dasar: 0 });

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3000);
  };

  const fetchHsd = async (isRefresh = false) => {
    if (isRefresh) setIsRefreshing(true);
    else setLoading(true);

    const cacheKey = 'hsd_master_data';

    // 1. Ambil dari Cache
    const cached = getFromCache(cacheKey);
    if (Array.isArray(cached)) setHsdList(cached);

    // 2. Jika Offline
    if (typeof window !== 'undefined' && !navigator.onLine) {
      if (isRefresh) setIsRefreshing(false);
      else setLoading(false);
      if (!Array.isArray(cached)) showToast('danger', 'Offline & belum ada data HSD di cache.');
      return;
    }

    // 3. Fetch Online
    try {
      const { data, error } = await supabase.from('master_hsd').select('*').order('nama_item');
      if (error) throw error;
      if (Array.isArray(data)) {
        setHsdList(data);
        saveToCache(cacheKey, data);
      }
    } catch (err) {
      console.error(err);
      showToast('danger', 'Gagal memuat data HSD: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      if (isRefresh) setIsRefreshing(false);
      else setLoading(false);
    }
  };

  useEffect(() => { fetchHsd(); }, []);

  const handleOpenAdd = () => {
    setEditingItem(null);
    setFormData({ tipe: 'Upah', kode: '', nama_item: '', satuan: 'Unit', harga_dasar: 0 });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (item) => {
    setEditingItem(item);
    setFormData({
      tipe: item.tipe, kode: item.kode || '', nama_item: item.nama_item, satuan: item.satuan, harga_dasar: item.harga_dasar
    });
    setIsModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (isSaving) return;
    if (typeof window !== 'undefined' && !navigator.onLine) {
      return showToast('danger', 'Tidak bisa menyimpan saat offline.');
    }

    const hargaNum = Number(formData.harga_dasar);
    if (!Number.isFinite(hargaNum) || hargaNum < 0) {
      return showToast('danger', 'Harga dasar harus berupa angka >= 0.');
    }

    const cleanName = String(formData.nama_item || '').trim();
    const cleanSatuan = String(formData.satuan || 'Unit').trim();
    const cleanTipe = String(formData.tipe || 'Upah').trim();

    if (!editingItem) {
      const dup = (Array.isArray(hsdList) ? hsdList : []).find(
        (h) =>
          String(h?.tipe || '').trim().toLowerCase() === cleanTipe.toLowerCase() &&
          String(h?.nama_item || '').trim().toLowerCase() === cleanName.toLowerCase() &&
          String(h?.satuan || '').trim().toLowerCase() === cleanSatuan.toLowerCase()
      );
      if (dup) {
        return showToast('danger', `Item "${cleanName}" (${cleanSatuan}) sudah ada di Master HSD. Silakan edit baris yang ada.`);
      }
    }

    setIsSaving(true);
    try {
      const payload = {
        tipe: cleanTipe,
        kode: String(formData.kode || '').trim() || null,
        nama_item: cleanName,
        satuan: cleanSatuan,
        harga_dasar: hargaNum
      };

      const { error } = editingItem
        ? await supabase.from('master_hsd').update(payload).eq('id', editingItem.id)
        : await supabase.from('master_hsd').insert([payload]);

      if (error) throw error;

      if (editingItem && activeProjectId) {
        try {
          const { data: sess } = await supabase.auth.getSession();
          const hdrs = { 'Content-Type': 'application/json' };
          if (sess?.session?.access_token) hdrs.Authorization = `Bearer ${sess.session.access_token}`;
          await fetch('/api/hsd/rebuild', {
            method: 'POST',
            headers: hdrs,
            body: JSON.stringify({ project_id: activeProjectId }),
          });
        } catch {
          // Non-blocking
        }
      }

      setIsModalOpen(false);
      showToast('success', editingItem ? 'Data HSD diperbarui & AHSP/WBS disinkronkan!' : 'Data HSD berhasil ditambahkan!');
      await fetchHsd(true);
    } catch (err) {
      showToast('danger', 'Gagal menyimpan: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || isDeleting) return;
    if (typeof window !== 'undefined' && !navigator.onLine) {
      return showToast('danger', 'Tidak bisa menghapus saat offline.');
    }

    setIsDeleting(true);
    try {
      const { error } = await supabase.from('master_hsd').delete().eq('id', deleteTarget.id);
      if (error) throw error;
      setDeleteTarget(null);
      showToast('success', 'Data HSD berhasil dihapus.');
      await fetchHsd(true);
    } catch (err) {
      showToast('danger', 'Gagal menghapus: ' + (err?.message || 'Gangguan jaringan'));
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredList = (Array.isArray(hsdList) ? hsdList : []).filter(h =>
    String(h?.nama_item || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    String(h?.kode || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (loading) {
    return (
      <div className="p-6 bg-slate-50 min-h-screen">
        <div className="max-w-6xl mx-auto bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
          <SkeletonLoader rows={10} cols={5} />
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 bg-slate-50 min-h-screen relative">
      
      {toast && (
        <div className={`fixed top-6 right-6 z-[9999] px-6 py-3 rounded-xl shadow-xl text-white font-bold animate-in slide-in-from-top-4 fade-in flex items-center gap-2 ${toast.type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'}`}>
          {toast.type === 'success' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
          {toast.message}
        </div>
      )}

      <div className="max-w-6xl mx-auto space-y-6 animate-in fade-in duration-300">
        
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-800 flex items-center gap-2 tracking-tight">Harga Satuan Dasar (HSD)</h1>
            <p className="text-sm text-slate-500 mt-1 font-medium">Database induk Material, Upah, dan Alat.</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
            <div className="relative group w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-500 transition-colors" />
              <input 
                type="text" placeholder="Cari item HSD..." 
                value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 pr-4 py-2.5 border border-slate-300 rounded-xl text-sm w-full shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all bg-white font-medium" 
              />
            </div>
            <div className="flex gap-2 w-full sm:w-auto">
              <button onClick={() => fetchHsd(true)} disabled={isRefreshing} className="flex-1 sm:flex-none justify-center px-4 py-2.5 text-sm font-bold text-slate-600 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors flex items-center gap-2 disabled:opacity-50 shadow-sm">
                <RefreshCw size={16} className={isRefreshing ? 'animate-spin' : ''} /> 
                {isRefreshing ? 'Memuat...' : 'Refresh'}
              </button>
              <button onClick={handleOpenAdd} className="flex-1 sm:flex-none justify-center px-5 py-2.5 text-sm font-bold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 shadow-md shadow-indigo-500/20 transition-all flex items-center gap-2">
                <Plus size={16} /> Tambah HSD
              </button>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
          <div className="overflow-x-auto max-h-[70vh]">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-300">
                <tr className="text-slate-600 text-xs uppercase tracking-wider">
                  <th className="p-4 font-bold border-b border-slate-300 sticky top-0 bg-slate-50 z-10 w-24 text-center">Tipe</th>
                  <th className="p-4 font-bold border-b border-slate-300 sticky top-0 bg-slate-50 z-10 w-28">Kode</th>
                  <th className="p-4 font-bold border-b border-slate-300 sticky top-0 bg-slate-50 z-10">Nama Item</th>
                  <th className="p-4 font-bold border-b border-slate-300 sticky top-0 bg-slate-50 z-10 w-24 text-center">Satuan</th>
                  <th className="p-4 font-bold border-b border-slate-300 text-right sticky top-0 bg-slate-50 z-10 w-40">Harga Dasar</th>
                  <th className="p-4 font-bold border-b border-slate-300 text-center sticky top-0 bg-slate-50 z-10 w-32">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-16 text-center text-slate-400 font-medium italic">Belum ada data HSD yang sesuai.</td>
                  </tr>
                ) : filteredList.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition-colors text-slate-700">
                    <td className="p-4 text-center">
                      <span className={`text-[10px] px-2.5 py-1 rounded-lg border font-bold uppercase tracking-wider ${
                        item.tipe === 'Upah' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                        item.tipe === 'Bahan' ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}>{item.tipe}</span>
                    </td>
                    <td className="p-4 font-mono text-xs font-bold text-slate-500">{item.kode || '-'}</td>
                    <td className="p-4 font-bold text-slate-800">{item.nama_item}</td>
                    <td className="p-4 text-center font-medium">{item.satuan}</td>
                    <td className="p-4 text-right font-bold tabular-nums text-slate-700">Rp {Number(item.harga_dasar).toLocaleString('id-ID')}</td>
                    <td className="p-4 text-center">
                      <div className="flex justify-center gap-2">
                        <button onClick={() => handleOpenEdit(item)} className="text-indigo-600 hover:text-indigo-800 p-2 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 transition-colors" title="Edit Data">
                          <Edit size={16} />
                        </button>
                        <button onClick={() => setDeleteTarget(item)} className="text-rose-500 hover:text-rose-700 p-2 bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-200 transition-colors" title="Hapus Data">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="px-6 py-5 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                {editingItem ? <Edit className="text-indigo-600" size={20}/> : <Plus className="text-indigo-600" size={20}/>}
                {editingItem ? 'Edit Data HSD' : 'Tambah HSD Baru'}
              </h2>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-rose-500 bg-white p-1.5 rounded-lg border border-slate-200 transition-colors"><X size={20} /></button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Tipe</label>
                  <select value={formData.tipe} onChange={e => setFormData({...formData, tipe: e.target.value})} className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none bg-white font-medium">
                    <option value="Upah">Upah</option><option value="Bahan">Bahan</option><option value="Alat">Alat</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Kode HSD</label>
                  <input type="text" value={formData.kode} onChange={e => setFormData({...formData, kode: e.target.value})} className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none font-mono" placeholder="cth: L.01" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Nama Item</label>
                <input required type="text" value={formData.nama_item} onChange={e => setFormData({...formData, nama_item: e.target.value})} className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none font-medium" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Satuan</label>
                  <select value={formData.satuan} onChange={e => setFormData({...formData, satuan: e.target.value})} className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none bg-white font-medium">
                    <option value="Unit">Unit</option><option value="LS">LS</option><option value="M3">M3</option><option value="M2">M2</option><option value="M1">M1</option><option value="Kg">Kg</option><option value="Ton">Ton</option><option value="Zak">Zak</option><option value="Liter">Liter</option><option value="OH">OH</option><option value="Jam">Jam</option><option value="Hari">Hari</option><option value="Buah">Buah</option><option value="Set">Set</option><option value="Batang">Batang</option><option value="Lembar">Lembar</option><option value="Roll">Roll</option><option value="Titik">Titik</option><option value="Paket">Paket</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5 uppercase tracking-wider">Harga Dasar (Rp)</label>
                  <input required type="number" value={formData.harga_dasar} onChange={e => setFormData({...formData, harga_dasar: Number(e.target.value)})} className="w-full border border-slate-300 p-2.5 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none font-bold tabular-nums" onFocus={(e) => e.target.select()} />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-5 border-t border-slate-100 mt-6">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-5 py-2.5 text-sm font-bold text-slate-600 border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors">Batal</button>
                <button type="submit" disabled={isSaving} className={`px-6 py-2.5 text-sm font-bold text-white rounded-xl shadow-md transition-all flex items-center gap-2 ${isSaving ? 'bg-indigo-400 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-500/20'}`}>
                  {isSaving ? <><Loader2 size={16} className="animate-spin" /> Menyimpan...</> : <><Save size={16} /> Simpan Data</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 duration-200 text-center p-6">
            <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-rose-100 mb-4 border border-rose-200">
              <AlertTriangle className="h-8 w-8 text-rose-600" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 mb-2">Hapus HSD Ini?</h3>
            <p className="text-sm text-slate-500 mb-6 font-medium">
              Anda akan menghapus <strong className="text-slate-800">{deleteTarget.nama_item}</strong> dari database.
            </p>
            <div className="flex justify-center gap-3">
              <button onClick={() => setDeleteTarget(null)} disabled={isDeleting} className="px-5 py-2.5 text-sm font-bold text-slate-600 border border-slate-300 rounded-xl hover:bg-slate-50 w-full transition-colors disabled:opacity-50">Batal</button>
              <button onClick={handleDeleteConfirm} disabled={isDeleting} className="px-5 py-2.5 text-sm font-bold bg-rose-600 text-white rounded-xl hover:bg-rose-700 shadow-md shadow-rose-500/20 w-full transition-colors flex items-center justify-center gap-2 disabled:bg-rose-400">
                {isDeleting ? <><Loader2 size={16} className="animate-spin" /> Menghapus...</> : <><Trash2 size={16} /> Ya, Hapus</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
