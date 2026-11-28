'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { getMfaStatus, verifyTotpCode } from '@/lib/services/mfa.service';
import { Mail, Lock, Loader2, Eye, EyeOff, ShieldCheck, KeyRound, Layers, FileCheck2, Sparkles } from 'lucide-react';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);

  // State 2FA TOTP Challenge
  const [mfaFactorId, setMfaFactorId] = useState(null);
  const [otpCode, setOtpCode] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  useEffect(() => {
    const errorParam = searchParams.get('error');
    if (errorParam === 'auth_failed') {
      setErrorMsg('Sesi Anda telah berakhir atau terjadi kesalahan autentikasi. Silakan login kembali.');

      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/login');
      }

      window.dispatchEvent(
        new CustomEvent('app-toast', {
          detail: { type: 'error', message: 'Sesi berakhir. Silakan login ulang.' },
        })
      );
    }
  }, [searchParams]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        throw new Error(error.message);
      }

      // Periksa apakah akun memiliki 2FA TOTP aktif dan perlu tantangan AAL2
      const mfaStatus = await getMfaStatus();
      if (mfaStatus.needsChallenge && mfaStatus.verifiedFactors[0]?.id) {
        setMfaFactorId(mfaStatus.verifiedFactors[0].id);
        setOtpCode('');
        return;
      }

      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      console.error(err);
      setErrorMsg(err.message || 'Gagal login. Periksa email dan password Anda.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyMfa = async (e) => {
    e.preventDefault();
    if (!mfaFactorId) return;
    setVerifyingOtp(true);
    setErrorMsg('');

    try {
      await verifyTotpCode(mfaFactorId, otpCode);
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setErrorMsg(err.message || 'Kode 2FA tidak valid.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    setErrorMsg('');

    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (error) throw error;

      if (data?.url) {
        window.location.href = data.url;
      } else {
        throw new Error('URL otentikasi Google tidak ditemukan.');
      }
    } catch (err) {
      console.error(err);
      setErrorMsg(err.message || 'Gagal login dengan Google.');
      setGoogleLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full relative flex flex-col lg:flex-row bg-cover bg-center bg-no-repeat overflow-hidden bg-[#070b14]"
      style={{ backgroundImage: "url('/login-bg.jpg')" }}
    >
      {/* DIRECTIONAL VIGNETTE: gelap elegan di kiri (area form), bening di kanan agar Logo Background tampil utuh */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#070b14]/90 via-[#070b14]/45 to-transparent" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#070b14]/80 via-transparent to-[#070b14]/35" />

      {/* LEFT PANEL (44%): EXECUTIVE AUTHENTICATION FORM (Di atas ruang gelap kiri background) */}
      <div className="relative z-10 w-full lg:w-[44%] xl:w-[42%] min-h-screen flex flex-col justify-between p-6 sm:p-10 xl:p-12 border-b lg:border-b-0 lg:border-r border-white/10">
        {/* TOP BRAND HEADER */}
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-white/10 backdrop-blur-md border border-amber-300/35 p-2 flex items-center justify-center shadow-xl shrink-0">
            <img
              src="/logo-divisi-infrastruktur.png"
              alt="Logo Divisi Infrastruktur"
              className="w-full h-full object-contain drop-shadow-lg"
            />
          </div>
          <div>
            <p className="text-[10px] font-extrabold tracking-[0.28em] uppercase text-amber-300">
              Divisi Infrastruktur
            </p>
            <h1 className="text-lg font-black text-white tracking-tight">
              InfraControl <span className="text-amber-300">PRO</span>
            </h1>
          </div>
        </div>

        {/* CENTER AUTH CARD */}
        <div className="w-full max-w-md mx-auto my-8">
          <div className="bg-white/95 backdrop-blur-xl rounded-3xl shadow-[0_24px_64px_-12px_rgba(0,0,0,0.70)] border border-white/25 overflow-hidden">
            <div className="h-1.5 w-full bg-gradient-to-r from-[#090d16] via-[#b48a2c] to-[#090d16]" />

            <div className="p-7 sm:p-9">
              {mfaFactorId ? (
                <form onSubmit={handleVerifyMfa} className="space-y-5">
                  <div className="text-center space-y-1.5">
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mb-2">
                      <ShieldCheck size={24} />
                    </div>
                    <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
                      Verifikasi 2FA (Authenticator)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Masukkan 6 digit kode OTP dari aplikasi Authenticator Anda untuk melanjutkan.
                    </p>
                  </div>

                  {errorMsg && (
                    <div className="bg-rose-50 text-rose-700 p-3 rounded-xl text-xs border border-rose-200 text-center font-bold">
                      {errorMsg}
                    </div>
                  )}

                  <div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      autoFocus
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-center font-mono text-2xl tracking-[0.45em] focus:bg-white focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={verifyingOtp || otpCode.length !== 6}
                    className="w-full bg-gradient-to-r from-[#090d16] via-[#1c2539] to-[#090d16] hover:brightness-110 text-amber-200 border border-amber-400/30 font-extrabold py-3.5 rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {verifyingOtp ? <Loader2 className="animate-spin" size={20} /> : 'Verifikasi & Masuk'}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await supabase.auth.signOut();
                      setMfaFactorId(null);
                      setOtpCode('');
                    }}
                    className="w-full text-xs font-bold text-slate-500 hover:text-slate-800 py-1"
                  >
                    Kembali ke Halaman Login
                  </button>
                </form>
              ) : (
                <>
                  <div className="mb-6">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-extrabold uppercase tracking-[0.18em] text-slate-600 mb-2.5">
                      <Lock size={10} className="text-amber-600" /> Portal Autentikasi Resmi
                    </span>
                    <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                      Masuk ke Ruang Kerja
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Gunakan akun korporasi terotorisasi untuk mengakses proyek Anda.
                    </p>
                  </div>

                  <form onSubmit={handleLogin} className="space-y-4">
                    {errorMsg && (
                      <div className="bg-rose-50 text-rose-700 p-3 rounded-xl text-xs border border-rose-200 text-center font-bold">
                        {errorMsg}
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-extrabold text-slate-600 mb-1.5 uppercase tracking-wider">
                        Alamat Email Korporasi
                      </label>
                      <div className="relative">
                        <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500/25 focus:border-slate-900 outline-none transition-all"
                          placeholder="nama@perusahaan.com"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between items-center mb-1.5">
                        <label className="block text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">
                          Kata Sandi
                        </label>
                        <span className="text-[11px] font-semibold text-slate-400">
                          Hubungi Admin IT untuk reset
                        </span>
                      </div>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full pl-11 pr-11 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500/25 focus:border-slate-900 outline-none transition-all"
                          placeholder="••••••••"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label="Tampilkan atau sembunyikan kata sandi"
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        >
                          {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-gradient-to-r from-[#090d16] via-[#1b2438] to-[#090d16] hover:brightness-110 text-amber-200 border border-amber-400/35 font-extrabold py-3.5 rounded-xl shadow-[0_10px_24px_-8px_rgba(9,13,22,0.55)] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {loading ? <Loader2 className="animate-spin" size={19} /> : 'Masuk ke Sistem'}
                    </button>
                  </form>

                  <div className="my-5 flex items-center justify-center gap-3">
                    <div className="h-px bg-slate-200 flex-1" />
                    <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-[0.2em]">
                      Atau Masuk Dengan
                    </span>
                    <div className="h-px bg-slate-200 flex-1" />
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleLogin}
                    disabled={googleLoading}
                    className="w-full bg-white border border-slate-300 hover:bg-slate-50 hover:border-slate-400 text-slate-800 font-bold py-3 rounded-xl shadow-sm transition-all flex items-center justify-center gap-3 disabled:opacity-50 text-sm"
                  >
                    {googleLoading ? (
                      <Loader2 className="animate-spin text-slate-400" size={18} />
                    ) : (
                      <>
                        <svg className="w-4 h-4" viewBox="0 0 24 24">
                          <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                          <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                          <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                          <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                        </svg>
                        Google Workspace / SSO
                      </>
                    )}
                  </button>

                  <div className="mt-6 text-center bg-slate-50 border border-slate-200/80 p-3 rounded-xl">
                    <p className="text-[11px] text-slate-500 font-medium leading-relaxed">
                      Akses terbatas bagi personel terotorisasi. Aktivitas masuk tercatat otomatis pada{' '}
                      <strong className="text-slate-700">Immutable Audit Log</strong>.
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* BOTTOM FOOTER LEFT */}
        <div className="text-center lg:text-left text-[11px] text-slate-300/90 font-medium space-x-3">
          <span>Kebijakan Privasi</span>
          <span>•</span>
          <span>Syarat &amp; Ketentuan</span>
          <span>•</span>
          <span>© 2026 InfraControl PRO</span>
        </div>
      </div>

      {/* RIGHT SHOWCASE (56%): AREA TENGAH 100% TERBUKA AGAR LOGO BACKGROUND TAMPIL UTUH & JELAS */}
      <div className="relative z-10 hidden lg:flex lg:w-[56%] xl:w-[58%] flex-col justify-between p-10 xl:p-14">
        {/* TOP RIGHT BADGE */}
        <div className="flex items-center justify-end">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-950/60 border border-amber-300/30 backdrop-blur-md text-[11px] font-extrabold uppercase tracking-[0.2em] text-amber-200 shadow-lg">
            <Sparkles size={12} className="text-amber-300" />
            Enterprise Construction ERP • ISO / PUPR / PSAK Ready
          </div>
        </div>

        {/* BOTTOM TRUST PILLARS BAR (Area Y=20%-80% dibiarkan 100% bebas untuk Logo Background) */}
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3.5 rounded-2xl bg-slate-950/65 backdrop-blur-md border border-white/15">
              <div className="flex items-center gap-2 mb-1">
                <KeyRound size={15} className="text-amber-300 shrink-0" />
                <p className="text-xs font-extrabold text-white">Hybrid RBAC &amp; 2FA</p>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug">
                Proteksi AAL2 TOTP &amp; isolasi akses lintas proyek.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-950/65 backdrop-blur-md border border-white/15">
              <div className="flex items-center gap-2 mb-1">
                <Layers size={15} className="text-amber-300 shrink-0" />
                <p className="text-xs font-extrabold text-white">Hard-Stop RAB</p>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug">
                Kunci pagu Available, Committed &amp; Actual atomik.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-950/65 backdrop-blur-md border border-white/15">
              <div className="flex items-center gap-2 mb-1">
                <FileCheck2 size={15} className="text-amber-300 shrink-0" />
                <p className="text-xs font-extrabold text-white">Immutable Audit</p>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug">
                Jejak audit permanen &amp; Signed URL 10 menit.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen w-full flex items-center justify-center bg-[#070b14] text-amber-200">
          <Loader2 className="animate-spin text-amber-400" size={38} />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}