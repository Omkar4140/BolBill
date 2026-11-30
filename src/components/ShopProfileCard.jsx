/**
 * ShopProfileCard.jsx — "दुकान की जानकारी" profile editor stored in localStorage.
 */
import { useState, useEffect } from 'react';
import { DEFAULT_SHOP_PROFILE, updateShopProfile } from '../store.js';

export default function ShopProfileCard({ lang, store, setStore, defaultOpen = false }) {
  const saved = store.shopProfile || DEFAULT_SHOP_PROFILE;
  const [open, setOpen] = useState(defaultOpen);
  const [form, setForm] = useState(saved);
  const [savedMsg, setSavedMsg] = useState(false);

  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);

  useEffect(() => {
    setForm(store.shopProfile || DEFAULT_SHOP_PROFILE);
  }, [store.shopProfile]);

  function handleSave(e) {
    e.preventDefault();
    setStore((prev) => updateShopProfile(prev, form));
    setSavedMsg(true);
    setTimeout(() => setSavedMsg(false), 2500);
  }

  const title = lang === 'mr'
    ? 'दुकानाची माहिती (दुकान की जानकारी)'
    : 'दुकान की जानकारी';

  return (
    <div id="shop-profile-card" className="bg-amber-50 border-2 border-slate-900 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[22px] font-black text-slate-950">🏪 {title}</h3>
          <p className="text-[20px] font-semibold text-slate-700 truncate">
            {saved.shopName || DEFAULT_SHOP_PROFILE.shopName}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="min-h-[64px] px-4 py-2 rounded-xl bg-white hover:bg-amber-100 border-2 border-slate-900 font-bold text-[20px] text-slate-950 shrink-0 cursor-pointer"
        >
          {open ? '▲' : (lang === 'mr' ? 'बदला' : lang === 'hi' ? 'बदलें' : 'Edit')}
        </button>
      </div>

      {open && (
        <form onSubmit={handleSave} className="space-y-3 pt-2 border-t border-amber-300">
          <div>
            <label className="block text-[20px] font-bold text-slate-900 mb-1">
              {lang === 'mr' ? 'दुकानाचे नाव' : lang === 'hi' ? 'दुकान का नाम' : 'Shop Name'}
            </label>
            <input
              type="text"
              value={form.shopName}
              onChange={(e) => setForm((f) => ({ ...f, shopName: e.target.value }))}
              placeholder="My Kirana Store"
              className="w-full min-h-[64px] px-4 py-3 rounded-xl bg-white border-2 border-slate-900 text-[20px] font-semibold text-slate-950"
            />
          </div>

          <div>
            <label className="block text-[20px] font-bold text-slate-900 mb-1">
              {lang === 'mr' ? 'मालकाचे नाव' : lang === 'hi' ? 'मालिक का नाम' : 'Owner Name'}
            </label>
            <input
              type="text"
              value={form.ownerName}
              onChange={(e) => setForm((f) => ({ ...f, ownerName: e.target.value }))}
              placeholder={lang === 'hi' ? 'नाम' : 'Owner name'}
              className="w-full min-h-[64px] px-4 py-3 rounded-xl bg-white border-2 border-slate-900 text-[20px] font-semibold text-slate-950"
            />
          </div>

          <div>
            <label className="block text-[20px] font-bold text-slate-900 mb-1">
              {lang === 'mr' ? 'फोन नंबर' : lang === 'hi' ? 'फ़ोन नंबर' : 'Phone'}
            </label>
            <input
              type="tel"
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              placeholder="9876543210"
              className="w-full min-h-[64px] px-4 py-3 rounded-xl bg-white border-2 border-slate-900 text-[20px] font-semibold text-slate-950"
            />
          </div>

          <div>
            <label className="block text-[20px] font-bold text-slate-900 mb-1">
              {lang === 'mr' ? 'पत्ता' : lang === 'hi' ? 'पता' : 'Address'}
            </label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              placeholder={lang === 'hi' ? 'दुकान का पता' : 'Shop address'}
              className="w-full min-h-[64px] px-4 py-3 rounded-xl bg-white border-2 border-slate-900 text-[20px] font-semibold text-slate-950"
            />
          </div>

          <div>
            <label className="block text-[20px] font-bold text-slate-900 mb-1">
              GSTIN ({lang === 'mr' ? 'ऐच्छिक' : lang === 'hi' ? 'वैकल्पिक' : 'Optional'})
            </label>
            <input
              type="text"
              value={form.gstin}
              onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))}
              placeholder="27ABCDE1234F1Z5"
              className="w-full min-h-[64px] px-4 py-3 rounded-xl bg-white border-2 border-slate-900 text-[20px] font-semibold text-slate-950"
            />
          </div>

          <button
            type="submit"
            className="w-full min-h-[64px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[20px] cursor-pointer"
          >
            ✓ {lang === 'mr' ? 'जतन करा' : lang === 'hi' ? 'सेव करें' : 'Save Shop Info'}
          </button>

          {savedMsg && (
            <p className="text-[20px] font-bold text-emerald-800 text-center">
              ✓ {lang === 'mr' ? 'माहिती सेव्ह झाली!' : lang === 'hi' ? 'जानकारी सेव हो गई!' : 'Shop info saved!'}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
