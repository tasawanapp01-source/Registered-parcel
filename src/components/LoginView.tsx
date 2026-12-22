import React, { useState, useRef, useEffect } from 'react';
import {
  Lock,
  User,
  KeyRound,
  ArrowRight,
  AlertCircle,
  AlertTriangle,
  WifiOff,
  PackageCheck,
  ShieldCheck,
  Boxes,
  Search,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useParcelSystem } from '../context/ParcelSystemContext';
import { ServerAuthStatusKind } from '../services/authApi';

interface LoginViewProps {
  onOpenPublicSearch?: () => void;
}

const MAX_FAILED_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 15;

export const LoginView: React.FC<LoginViewProps> = ({ onOpenPublicSearch }) => {
  const {
    loginWithCredentials,
    setupInitialAdmin,
    needsInitialAdminSetup,
    authDbStatus,
    authDbMessage,
    retryAuthConnection,
  } = useParcelSystem();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isCapsLockOn, setIsCapsLockOn] = useState(false);

  // First-run initial admin setup state
  const [setupFullName, setSetupFullName] = useState('ผู้ดูแลระบบหลัก');
  const [setupUsername, setSetupUsername] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [errorKind, setErrorKind] = useState<ServerAuthStatusKind | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitPhaseLabel, setSubmitPhaseLabel] = useState('กำลังตรวจสอบสิทธิ์...');
  const [isRetryingConn, setIsRetryingConn] = useState(false);

  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = setInterval(() => {
      setCooldownLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownLeft]);

  const clearError = () => {
    if (errorMsg) {
      setErrorMsg('');
      setErrorKind(null);
    }
  };

  const handlePasswordKeyEvent = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setIsCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const runLogin = async () => {
    if (submittingRef.current || cooldownLeft > 0) return;
    submittingRef.current = true;
    setErrorMsg('');
    setErrorKind(null);
    setIsSubmitting(true);
    setSubmitPhaseLabel('กำลังตรวจสอบสิทธิ์...');

    try {
      const result = await loginWithCredentials(username, password, (phase, attempt) => {
        if (phase === 'slow') {
          setSubmitPhaseLabel('ฐานข้อมูลตอบสนองช้า กำลังรอการยืนยัน...');
        } else if (phase === 'retrying') {
          setSubmitPhaseLabel(`กำลังเชื่อมต่อฐานข้อมูลใหม่ (${attempt}/2)...`);
        } else {
          setSubmitPhaseLabel('กำลังตรวจสอบสิทธิ์...');
        }
      });

      if (result.success) {
        setFailedAttempts(0);
        setCooldownLeft(0);
        setPassword('');
        return;
      }

      setErrorKind(result.status);
      setErrorMsg(result.message);

      if (result.status === 'rate_limited') {
        const waitSecs = Math.max(5, Number(result.retryAfterSeconds) || COOLDOWN_SECONDS);
        setCooldownLeft(waitSecs);
        setFailedAttempts(0);
        return;
      }

      // นับจำนวนครั้งเฉพาะกรณีรหัสผ่าน/ชื่อผู้ใช้ไม่ถูกต้องเท่านั้น ไม่นับเมื่อเน็ตหลุดหรือฐานข้อมูลช้า
      if (result.status === 'invalid_credentials') {
        setFailedAttempts((prev) => {
          const next = prev + 1;
          if (next >= MAX_FAILED_ATTEMPTS) {
            setCooldownLeft(COOLDOWN_SECONDS);
            return 0;
          }
          return next;
        });
      }
    } catch {
      setErrorKind('network_error');
      setErrorMsg(
        'เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูล กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง'
      );
    } finally {
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runLogin();
  };

  const handleManualRetryConnection = async () => {
    if (isRetryingConn) return;
    setIsRetryingConn(true);
    try {
      await retryAuthConnection();
    } finally {
      setIsRetryingConn(false);
    }
  };

  const handleSetupAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setErrorMsg('');
    setErrorKind(null);

    const cleanName = setupFullName.trim();
    const cleanUser = setupUsername.trim();
    if (!cleanName || !cleanUser) {
      setErrorKind('validation_error');
      setErrorMsg('กรุณากรอกชื่อ-นามสกุลและชื่อผู้ใช้งานให้ครบถ้วน');
      return;
    }
    if (setupPassword.length < 6) {
      setErrorKind('validation_error');
      setErrorMsg('รหัสผ่านผู้ดูแลระบบต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setErrorKind('validation_error');
      setErrorMsg('รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitPhaseLabel('กำลังสร้างบัญชีผู้ดูแลระบบ...');
    try {
      const result = await setupInitialAdmin({
        username: cleanUser,
        password: setupPassword,
        fullName: cleanName,
      });
      if (result.success) {
        setSetupPassword('');
        setSetupConfirmPassword('');
        return;
      }
      setErrorKind(result.status);
      setErrorMsg(result.message);
    } catch {
      setErrorKind('network_error');
      setErrorMsg('ไม่สามารถสร้างบัญชีผู้ดูแลระบบเริ่มต้นได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  };

  const isConnectionError =
    errorKind === 'timeout' ||
    errorKind === 'network_error' ||
    errorKind === 'schema_missing' ||
    errorKind === 'server_unavailable';
  const isWarningError =
    errorKind === 'account_disabled' ||
    errorKind === 'rate_limited' ||
    isConnectionError;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden selection:bg-indigo-100 selection:text-indigo-900">
      {/* Background radial gradients for bright light theme */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-gradient-to-br from-indigo-200/50 via-sky-200/30 to-transparent rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-[450px] h-[450px] bg-emerald-100/60 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-10 left-10 w-[350px] h-[350px] bg-amber-100/50 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md relative z-10">
        {/* Branding & Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-600 via-indigo-600 to-blue-500 text-white mb-4 shadow-xl shadow-indigo-500/25 ring-8 ring-indigo-50/80 transition-transform hover:scale-105 duration-200">
            <PackageCheck className="w-8 h-8" />
          </div>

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

        {/* Login Card */}
        <div className="bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl p-6 sm:p-8 shadow-xl shadow-slate-200/60">
          <div className="flex items-center justify-between pb-5 border-b border-slate-100 mb-5">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {needsInitialAdminSetup ? 'ตั้งค่าผู้ดูแลระบบครั้งแรก' : 'เข้าสู่ระบบ'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {needsInitialAdminSetup
                  ? 'ไม่พบบัญชีสมาชิกในระบบ กรุณาสร้างบัญชีผู้ดูแลระบบหลัก (เปิดใช้งานได้ครั้งเดียว)'
                  : 'กรอกชื่อผู้ใช้งานและรหัสผ่านเพื่อเข้าใช้งานระบบ'}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200/70 flex items-center justify-center text-slate-600 shrink-0">
              {needsInitialAdminSetup ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
              ) : (
                <Lock className="w-4 h-4" />
              )}
            </div>
          </div>

          {/* Connection status notice (only shown when connecting slowly, disconnected, or schema missing) */}
          {(authDbStatus === 'slow' ||
            authDbStatus === 'error' ||
            authDbStatus === 'schema_missing') && (
            <div
              role="status"
              className={`mb-4 p-3 rounded-xl border text-xs flex items-start justify-between gap-2.5 ${
                authDbStatus === 'slow'
                  ? 'bg-sky-50 border-sky-200 text-sky-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {authDbStatus === 'slow' ? (
                  <Loader2 className="w-4 h-4 shrink-0 text-sky-600 animate-spin mt-0.5" />
                ) : (
                  <WifiOff className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                )}
                <div className="space-y-1 min-w-0">
                  <span className="leading-relaxed font-medium block">{authDbMessage}</span>
                  {authDbMessage.includes('ไม่พบเซิร์ฟเวอร์ยืนยันตัวตน') && (
                    <span className="block text-[11px] text-amber-800/90 leading-relaxed">
                      หากเปิดผ่าน GitHub Pages หรือโฮสต์ไฟล์นิ่ง ระบบจะไม่มีเซิร์ฟเวอร์ยืนยันตัวตนในตัว
                      กรุณาเปิดผ่านลิงก์เซิร์ฟเวอร์หลักของระบบ หรือกำหนดค่า{' '}
                      <code className="font-mono font-semibold">VITE_AUTH_API_BASE_URL</code>{' '}
                      ชี้ไปยังเซิร์ฟเวอร์หลัก (การค้นหาพัสดุด้านล่างยังใช้งานได้ตามปกติ)
                    </span>
                  )}
                </div>
              </div>
              {authDbStatus !== 'slow' && (
                <button
                  type="button"
                  onClick={() => void handleManualRetryConnection()}
                  disabled={isRetryingConn}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100/70 border border-amber-300 text-amber-900 font-semibold text-[11px] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isRetryingConn ? 'animate-spin' : ''}`} />
                  <span>เชื่อมต่อใหม่</span>
                </button>
              )}
            </div>
          )}

          {/* Error / Warning Alert */}
          {errorMsg && (
            <div
              role="alert"
              className={`mb-5 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 shadow-xs ${
                isWarningError
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {isConnectionError ? (
                <WifiOff className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              ) : isWarningError ? (
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              )}
              <div className="flex-1 space-y-2 min-w-0">
                <p className="font-semibold leading-relaxed">{errorMsg}</p>
                {errorKind === 'invalid_credentials' && failedAttempts > 0 && (
                  <p className="text-[11px] text-rose-700/90">
                    เคล็ดลับ: กดรูปดวงตาในช่องรหัสผ่านเพื่อตรวจสอบตัวอักษรที่กรอกได้ (เหลือโอกาส{' '}
                    {MAX_FAILED_ATTEMPTS - failedAttempts} ครั้งก่อนพักการลองชั่วคราว)
                  </p>
                )}
                {isConnectionError &&
                  errorKind !== 'schema_missing' &&
                  errorKind !== 'server_unavailable' &&
                  !needsInitialAdminSetup && (
                  <button
                    type="button"
                    onClick={() => void runLogin()}
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100/70 border border-amber-300 text-amber-900 font-semibold text-[11px] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${isSubmitting ? 'animate-spin' : ''}`} />
                    <span>ลองเข้าสู่ระบบอีกครั้ง</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Cooldown notice after repeated wrong password attempts */}
          {cooldownLeft > 0 && (
            <div
              role="status"
              className="mb-4 p-3 bg-slate-100 border border-slate-300 rounded-xl text-slate-700 text-xs flex items-center gap-2 font-medium"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-slate-500" />
              <span>
                ลองรหัสผ่านผิดหลายครั้ง กรุณารอสักครู่ ({cooldownLeft} วินาที) ก่อนลองใหม่
              </span>
            </div>
          )}

          {needsInitialAdminSetup ? (
            <form onSubmit={(e) => void handleSetupAdminSubmit(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="setup-fullname"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  ชื่อ-นามสกุล / ตำแหน่งผู้ดูแลระบบ
                </label>
                <input
                  id="setup-fullname"
                  type="text"
                  disabled={isSubmitting}
                  required
                  value={setupFullName}
                  onChange={(e) => {
                    setSetupFullName(e.target.value);
                    clearError();
                  }}
                  placeholder="เช่น ผู้ดูแลระบบหลัก"
                  className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-300 rounded-xl text-slate-900 placeholder-slate-400 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-600 transition-all disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="setup-username"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  ชื่อผู้ใช้งาน (Username)
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <User className="w-4 h-4" />
                  </div>
                  <input
                    id="setup-username"
                    type="text"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={isSubmitting}
                    required
                    value={setupUsername}
                    onChange={(e) => {
                      setSetupUsername(e.target.value);
                      clearError();
                    }}
                    placeholder="ตั้งชื่อผู้ใช้งานผู้ดูแลระบบ"
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-300 rounded-xl text-slate-900 placeholder-slate-400 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-600 transition-all disabled:opacity-60"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="setup-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <input
                    id="setup-password"
                    type={showSetupPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    minLength={6}
                    disabled={isSubmitting}
                    required
                    value={setupPassword}
                    onChange={(e) => {
                      setSetupPassword(e.target.value);
                      clearError();
                    }}
                    placeholder="ตั้งรหัสผ่านที่ปลอดภัย"
                    className="w-full pl-10 pr-11 py-2.5 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-300 rounded-xl text-slate-900 placeholder-slate-400 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-600 transition-all disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSetupPassword((prev) => !prev)}
                    aria-label={showSetupPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                  >
                    {showSetupPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="setup-confirm-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  ยืนยันรหัสผ่าน
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <input
                    id="setup-confirm-password"
                    type={showSetupPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    minLength={6}
                    disabled={isSubmitting}
                    required
                    value={setupConfirmPassword}
                    onChange={(e) => {
                      setSetupConfirmPassword(e.target.value);
                      clearError();
                    }}
                    placeholder="กรอกรหัสผ่านอีกครั้ง"
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-300 rounded-xl text-slate-900 placeholder-slate-400 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-600 transition-all disabled:opacity-60"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full mt-3 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-semibold text-sm rounded-xl transition-all shadow-md shadow-emerald-600/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{submitPhaseLabel}</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>สร้างบัญชีผู้ดูแลระบบเริ่มต้น</span>
                  </>
                )}
              </button>
            </form>
          ) : (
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
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={isSubmitting}
                    required
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      clearError();
                    }}
                    placeholder="กรอกชื่อผู้ใช้งาน"
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-300 rounded-xl text-slate-900 placeholder-slate-400 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-600 transition-all disabled:opacity-60"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    รหัสผ่าน (Password)
                  </label>
                  {isCapsLockOn && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                      <AlertTriangle className="w-3 h-3" />
                      Caps Lock เปิดอยู่
                    </span>
                  )}
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={isSubmitting}
                    required
                    value={password}
                    onKeyUp={handlePasswordKeyEvent}
                    onKeyDown={handlePasswordKeyEvent}
                    onBlur={() => setIsCapsLockOn(false)}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearError();
                    }}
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
                disabled={isSubmitting || cooldownLeft > 0}
                className="w-full mt-3 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-semibold text-sm rounded-xl transition-all shadow-md shadow-indigo-600/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{submitPhaseLabel}</span>
                  </>
                ) : cooldownLeft > 0 ? (
                  <span>กรุณารอ {cooldownLeft} วินาที</span>
                ) : (
                  <>
                    <span>เข้าสู่ระบบ</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>ยืนยันตัวตนฝั่งเซิร์ฟเวอร์ · ผู้ดูแลระบบ · เจ้าหน้าที่ · ครู</span>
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
