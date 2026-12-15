import React, { useState, useEffect } from 'react';
import { X, Loader2, Mail, Lock, Phone, Globe, ShieldCheck, Check, ChevronRight } from 'lucide-react';
import { errorMessage, signIn, signUp } from '../services/api';
import { setAuthSession } from '../lib/auth';
import { oauthProviders } from '../services/platform';
import toast from 'react-hot-toast';

interface AuthModalProps {
    isOpen: boolean;
    onClose: () => void;
}

const COUNTRY_CODES = [
    { code: '+1', label: '🇺🇸 US' },
    { code: '+33', label: '🇫🇷 FR' },
    { code: '+44', label: '🇬🇧 UK' },
    { code: '+49', label: '🇩🇪 DE' },
    { code: '+91', label: '🇮🇳 IN' },
    { code: '+216', label: '🇹🇳 TN' },
];

const LANGUAGES = [
    { value: 'en', label: 'English' },
    { value: 'fr', label: 'Français' },
];

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose }) => {
    const [isSignIn, setIsSignIn] = useState(true);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');

    // Extra signup fields
    const [countryCode, setCountryCode] = useState('+1');
    const [phoneNumber, setPhoneNumber] = useState('');
    const [language, setLanguage] = useState('en');

    const [loading, setLoading] = useState(false);
    // Google / Microsoft sign-in, shown only when configured on the server.
    const [providers, setProviders] = useState<{ id: string; label: string }[]>([]);
    useEffect(() => {
        if (isOpen) oauthProviders().then(setProviders).catch(() => setProviders([]));
    }, [isOpen]);

    // Password strength state
    const [pwdStrength, setPwdStrength] = useState({
        length: false,
        upper: false,
        lower: false,
        number: false,
        special: false,
    });

    useEffect(() => {
        // Evaluate password strength live
        setPwdStrength({
            length: password.length >= 8,
            upper: /[A-Z]/.test(password),
            lower: /[a-z]/.test(password),
            number: /[0-9]/.test(password),
            special: /[^A-Za-z0-9]/.test(password),
        });
    }, [password]);

    const isPasswordValid = Object.values(pwdStrength).every(Boolean);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!isSignIn && !isPasswordValid) {
            toast.error("Please meet all password requirements before signing up.");
            return;
        }

        setLoading(true);

        try {
            if (isSignIn) {
                setAuthSession(await signIn(email, password));
                toast.success('Signed in');
            } else {
                const phone = phoneNumber.trim() ? `${countryCode}${phoneNumber.trim()}` : undefined;
                setAuthSession(await signUp({ email, password, phone, language }));
                toast.success('Account created. You are signed in.');
            }
            setPassword('');
            onClose();
        } catch (error: any) {
            toast.error(await errorMessage(error, 'Authentication failed'));
        } finally {
            setLoading(false);
        }
    };

    const PasswordRequirement = ({ met, text }: { met: boolean; text: string }) => (
        <div className={`flex items-center text-xs transition-colors duration-300 ${met ? 'text-green-500' : 'text-gray-400'}`}>
            {met ? <Check className="w-3 h-3 mr-1.5" /> : <div className="w-1 h-1 rounded-full bg-gray-300 mr-2 ml-1" />}
            <span>{text}</span>
        </div>
    );

    return (
        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 sm:p-6 opacity-100 transition-opacity">
            <div className="bg-white/95 backdrop-blur-xl border border-white/20 rounded-3xl w-full max-w-[440px] shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-300 ease-out">
                {/* Header Decoration */}
                <div className="h-2 w-full bg-accent-600" />

                <div className="p-8">
                    <div className="flex justify-between items-start mb-8">
                        <div>
                            <h2 className="text-3xl font-extrabold text-ink mb-2">
                                {isSignIn ? 'Welcome Back' : 'Create Account'}
                            </h2>
                            <p className="text-sm text-gray-500 font-medium">
                                {isSignIn ? 'Sign in to access your dashboards' : 'Join us to unlock BI Agent'}
                            </p>
                        </div>
                        <button
                            onClick={onClose}
                            className="bg-gray-100/50 hover:bg-gray-200 text-gray-400 hover:text-gray-600 rounded-full p-2 transition-all"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    {providers.length > 0 && (
                        <div className="mb-6 space-y-2">
                            {providers.map((p) => (
                                <a
                                    key={p.id}
                                    href={`${import.meta.env.VITE_API_URL || ''}/api/auth/oauth/${encodeURIComponent(p.id)}/start`}
                                    className="btn btn-secondary w-full justify-center"
                                >
                                    Continue with {p.label}
                                </a>
                            ))}
                            <div className="flex items-center gap-3 pt-2 text-xs text-gray-400">
                                <span className="h-px flex-1 bg-gray-200" /> or with e-mail <span className="h-px flex-1 bg-gray-200" />
                            </div>
                        </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-5">
                        {/* Email Input */}
                        <div className="space-y-1.5">
                            <label className="block text-sm font-semibold text-gray-700">Email Address</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                                    <Mail className="h-5 w-5 text-gray-400 group-focus-within:text-blue-500 transition-colors" />
                                </div>
                                <input
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="pl-11 block w-full bg-gray-50/50 border border-gray-200 rounded-xl py-2.5 px-4 text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all font-medium placeholder:font-normal placeholder:text-gray-400"
                                    placeholder="you@company.com"
                                    required
                                />
                            </div>
                        </div>

                        {/* Sign Up Exclusive Fields (Phone & Language) */}
                        <div className={`grid grid-rows-[0fr] transition-all duration-500 ease-in-out ${!isSignIn ? 'grid-rows-[1fr]' : ''}`}>
                            <div className="overflow-hidden space-y-5">
                                <div className="space-y-1.5 pt-1">
                                    <label className="block text-sm font-semibold text-gray-700">Phone Number</label>
                                    <div className="flex rounded-xl shadow-sm">
                                        <div className="relative">
                                            <select
                                                value={countryCode}
                                                onChange={(e) => setCountryCode(e.target.value)}
                                                className="h-full pl-3 pr-8 py-2.5 bg-gray-50/50 border border-r-0 border-gray-200 rounded-l-xl text-gray-700 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-colors appearance-none"
                                            >
                                                {COUNTRY_CODES.map(c => <option key={c.code} value={c.code}>{c.label} {c.code}</option>)}
                                            </select>
                                            <div className="absolute inset-y-0 right-0 flex items-center px-2 pointer-events-none">
                                                <ChevronRight className="w-4 h-4 text-gray-400 rotate-90" />
                                            </div>
                                        </div>
                                        <div className="relative flex-1">
                                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                                <Phone className="h-4 w-4 text-gray-400 group-focus-within:text-blue-500 transition-colors" />
                                            </div>
                                            <input
                                                type="tel"
                                                value={phoneNumber}
                                                onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ''))} // Numeric only
                                                className="pl-9 block w-full h-full bg-gray-50/50 border border-gray-200 rounded-r-xl py-2.5 px-4 text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all font-medium placeholder:font-normal placeholder:text-gray-400"
                                                placeholder="555 123 4567"
                                                required={!isSignIn}
                                            />
                                        </div>
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-sm font-semibold text-gray-700">Language Preference</label>
                                    <div className="relative group">
                                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                                            <Globe className="h-5 w-5 text-gray-400 group-focus-within:text-blue-500 transition-colors" />
                                        </div>
                                        <select
                                            value={language}
                                            onChange={(e) => setLanguage(e.target.value)}
                                            className="pl-11 block w-full bg-gray-50/50 border border-gray-200 rounded-xl py-2.5 px-4 text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all font-medium appearance-none"
                                        >
                                            {LANGUAGES.map(lang => (
                                                <option key={lang.value} value={lang.value}>{lang.label}</option>
                                            ))}
                                        </select>
                                        <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none">
                                            <ChevronRight className="w-5 h-5 text-gray-400 rotate-90" />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Password Input */}
                        <div className="space-y-1.5">
                            <label className="block text-sm font-semibold text-gray-700">Password</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                                    <Lock className="h-5 w-5 text-gray-400 group-focus-within:text-blue-500 transition-colors" />
                                </div>
                                <input
                                    type="password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className="pl-11 block w-full bg-gray-50/50 border border-gray-200 rounded-xl py-2.5 px-4 text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all font-medium placeholder:font-normal placeholder:text-gray-400 tracking-widest"
                                    placeholder="••••••••"
                                    required
                                />
                            </div>

                            {/* Live Password Strength Checker (Sign Up Only) */}
                            {!isSignIn && (
                                <div className="bg-gray-50/80 rounded-lg p-3 mt-2 border border-gray-100">
                                    <div className="flex items-center gap-1.5 mb-2">
                                        <ShieldCheck className={`w-4 h-4 ${isPasswordValid ? 'text-green-500' : 'text-gray-400'}`} />
                                        <span className="text-xs font-semibold text-gray-600">Password Strength Requirements</span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-y-2 gap-x-1">
                                        <PasswordRequirement met={pwdStrength.length} text="8+ characters" />
                                        <PasswordRequirement met={pwdStrength.upper} text="Uppercase letter" />
                                        <PasswordRequirement met={pwdStrength.lower} text="Lowercase letter" />
                                        <PasswordRequirement met={pwdStrength.number} text="Number" />
                                        <PasswordRequirement met={pwdStrength.special} text="Special character" />
                                    </div>
                                </div>
                            )}
                        </div>

                        <button
                            type="submit"
                            disabled={loading || (!isSignIn && !isPasswordValid)}
                            className="w-full flex justify-center items-center gap-2 py-3 px-4 rounded-xl shadow-[0_4px_14px_0_rgba(37,99,235,0.39)] text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 hover:shadow-[0_6px_20px_rgba(37,99,235,0.23)] hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:shadow-none disabled:transform-none transition-all mt-4"
                        >
                            {loading ? (
                                <Loader2 className="w-5 h-5 animate-spin" />
                            ) : isSignIn ? (
                                'Sign In to Dashboard'
                            ) : (
                                'Create Free Account'
                            )}
                        </button>
                    </form>

                    <div className="mt-8 text-center pt-6 border-t border-gray-100">
                        <p className="text-sm font-medium text-gray-500">
                            {isSignIn ? "New to BI Agent?" : 'Already a member?'}
                            <button
                                onClick={() => {
                                    setIsSignIn(!isSignIn);
                                    setCountryCode('+1');
                                    setPhoneNumber('');
                                    setLanguage('en');
                                    setPassword(''); // Reset password to re-trigger checkers cleanly
                                }}
                                className="ml-1.5 font-bold text-blue-600 hover:text-blue-800 transition-colors"
                            >
                                {isSignIn ? 'Sign up for free' : 'Sign in'}
                            </button>
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
};
