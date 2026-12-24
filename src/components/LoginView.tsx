import React, { useState } from 'react';
import {
  Lock,
  User,
  KeyRound,
  ArrowRight,
  AlertCircle,
  PackageCheck,
  ShieldCheck,
  Boxes,
  Search,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import { useParcelSystem } from '../context/ParcelSystemContext';

interface LoginViewProps {
  onOpenPublicSearch?: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ onOpenPublicSearch }) => {
  const { loginWithCredentials } = useParcelSystem();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      const result = await loginWithCredentials(username, password);
      if (!result.success) {
        setErrorMsg(result.message);
        setIsSubmitting(false);
      }
    } catch {
      setErrorMsg('ไม่สามารถติดต่อฐานข้อมูล Supabase เพื่อตรวจสอบสิทธิ์ได้ กรุณาลองใหม่อีกครั้ง');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden selection:bg-indigo-100 selection:text-indigo-900">
      {/* Background radial gradients for bright light theme */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-gradient-to-br from-indigo-200/50 via-sky-200/30 to-transparent rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-[450px] h-[450px] bg-emerald-100/60 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-10 left-10 w-[350px] h-[350px] bg-amber-100/50 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md relative z-10">
        {/* Branding & Header */}
        <div className="text-center mb-8">
          {/* New Modern System Logo */}
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-600 via-indigo-600 to-blue-500 text-white mb-4 shadow-xl shadow-indigo-500/25 ring-8 ring-indigo-50/80 transition-transform hover:scale-105 duration-200">
            <PackageCheck className="w-8 h-8" />
          </div>

          {/* System Title with Icons */}
          <div className="flex items-center justify-center gap-2 mb-1.5 flex-wrap">
            <Boxes className="w-6 h-6 text-indigo-600 shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
              ระบบลงทะเบียนพัสดุ
            </h1>
            <PackageCheck className="w-6 h-6 text-emerald-600 shrink-0 hidden sm:inline-block" />
          </div>
          <p className="text-xs sm:text-sm font-medium text-slate-500">
            Student Parcel Registration & Tracking System
          </p>
        </div>

        {/* Login Card (Light Bright Theme) */}
        <div className="bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl p-6 sm:p-8 shadow-xl shadow-slate-200/60">
          <div className="flex items-center justify-between pb-5 border-b border-slate-100 mb-6">
            <div>
              <h2 className="text-lg font-bold text-slate-900">เข้าสู่ระบบ</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                กรอกชื่อผู้ใช้งานและรหัสผ่านเพื่อเข้าใช้งานระบบ
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200/70 flex items-center justify-center text-slate-600">
              <Lock className="w-4 h-4" />
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mb-5 p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-start gap-2.5 shadow-xs"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              <span className="font-semibold">{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-username"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                ชื่อผู้ใช้งาน (Username)
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4" />
                </div>
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  required
                  disabled={isSubmitting}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="กรอกชื่อผู้ใช้งาน"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-300 rounded-xl text-slate-900 placeholder-slate-400 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-600 transition-all disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                รหัสผ่าน (Password)
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <KeyRound className="w-4 h-4" />
                </div>
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  disabled={isSubmitting}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="กรอกรหัสผ่าน"
                  className="w-full pl-10 pr-11 py-2.5 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-300 rounded-xl text-slate-900 placeholder-slate-400 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-600 transition-all disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                  title={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full mt-3 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-semibold text-sm rounded-xl transition-all shadow-md shadow-indigo-600/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>กำลังตรวจสอบข้อมูล...</span>
                </>
              ) : (
                <>
                  <span>เข้าสู่ระบบ</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>ความปลอดภัยระดับระบบ: ผู้ดูแลระบบ · เจ้าหน้าที่ · ครู</span>
          </div>
        </div>

        {/* Public Parcel Search Link Card (No Login Required) */}
        <a
          href="#search"
          onClick={(e) => {
            if (onOpenPublicSearch) {
              e.preventDefault();
              onOpenPublicSearch();
            }
          }}
          className="mt-4 group block bg-white/95 hover:bg-indigo-50/80 border border-indigo-200 hover:border-indigo-400 rounded-2xl p-4 shadow-sm transition-all"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-indigo-600 group-hover:bg-indigo-700 text-white flex items-center justify-center shrink-0 shadow-xs transition-colors">
                <Search className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900 group-hover:text-indigo-700 transition-colors">
                  ค้นหา & ติดตามพัสดุ
                </div>
                <div className="text-xs text-slate-500 truncate">
                  ค้นหาจากเลขพัสดุ ชื่อ-นามสกุล หรือรหัสนักเรียน
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-indigo-600 shrink-0 transition-transform group-hover:translate-x-0.5" />
          </div>
        </a>

        {/* Footer info */}
        <p className="text-center text-xs text-slate-500 mt-4">
          หากลืมรหัสผ่านหรือต้องการเพิ่มบัญชีผู้ใช้ใหม่ กรุณาติดต่อผู้ดูแลระบบ
        </p>
      </div>
    </div>
  );
};
