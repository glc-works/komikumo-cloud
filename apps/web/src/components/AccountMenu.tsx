import { useEffect, useRef, useState } from "react";
import type { Lang } from "../lib/i18n";
import {
  formatAccountLabel,
  getOidcHostLabel,
  type OidcUserProfile,
  type StartOidcLoginOptions,
} from "../oidc";

interface AccountMenuProps {
  lang: Lang;
  token: string;
  userProfile: OidcUserProfile | null;
  oidcConfigured: boolean;
  onSignIn: (options?: StartOidcLoginOptions) => void;
  onSignOut: () => void;
  onSwitchAccount: () => void;
  onOpenLibrary: () => void;
}

export function AccountMenu({
  lang,
  token,
  userProfile,
  oidcConfigured,
  onSignIn,
  onSignOut,
  onSwitchAccount,
  onOpenLibrary,
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const isId = lang === "id";
  const oidcHost = getOidcHostLabel();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!token && !oidcConfigured) {
    return null;
  }

  const account = formatAccountLabel(userProfile);

  return (
    <div className="account-menu-wrap" ref={wrapRef}>
      {token ? (
        <button
          type="button"
          className="btn-ghost btn-sm header-auth-btn account-trigger-btn"
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => setOpen((prev) => !prev)}
          title={`${account.displayName} (${account.secondary})`}
        >
          <span className="account-avatar" aria-hidden="true">
            {account.initial}
          </span>
          <span className="account-trigger-label">{account.shortLabel}</span>
          <span className="account-caret" aria-hidden="true">
            ▾
          </span>
        </button>
      ) : (
        <button
          type="button"
          className="btn-primary btn-sm header-auth-btn account-trigger-btn"
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => setOpen((prev) => !prev)}
        >
          <span>{isId ? "Masuk GLC ID" : "GLC ID Sign in"}</span>
          <span className="account-caret" aria-hidden="true">
            ▾
          </span>
        </button>
      )}

      {open && (
        <div
          className="account-popover"
          role="dialog"
          aria-label={isId ? "Menu Akun GLC ID" : "GLC ID Account Menu"}
        >
          {token ? (
            <>
              <div className="account-identity-box">
                <p className="account-kicker">
                  {isId ? "SESI GLC ID AKTIF" : "ACTIVE GLC ID SESSION"}
                </p>
                <div className="account-identity-row">
                  <span className="account-avatar lg" aria-hidden="true">
                    {account.initial}
                  </span>
                  <div className="account-identity-meta">
                    <strong className="account-identity-name">{account.displayName}</strong>
                    <span className="account-identity-sub">{account.secondary}</span>
                  </div>
                </div>
              </div>
              <div className="account-popover-actions">
                <button
                  type="button"
                  className="btn-secondary btn-sm account-action-btn"
                  onClick={() => {
                    setOpen(false);
                    onOpenLibrary();
                  }}
                >
                  {isId ? "Buka Pustakaku" : "Open My Library"}
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm account-action-btn"
                  onClick={() => {
                    setOpen(false);
                    onSwitchAccount();
                  }}
                >
                  {isId ? "Ganti Akun GLC ID" : "Switch GLC ID Account"}
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm account-action-btn account-signout-btn"
                  onClick={() => {
                    setOpen(false);
                    onSignOut();
                  }}
                >
                  {isId ? "Keluar" : "Sign out"}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="account-identity-box">
                <p className="account-kicker">GLC ID · {oidcHost}</p>
                <strong className="account-identity-name">
                  {isId ? "Masuk dengan Akun GLC ID" : "Sign in with GLC ID"}
                </strong>
                <p className="account-helper-note">
                  {isId
                    ? "Untuk menghindari salah login saat multi-sesi di browser, pilih akun GLC ID secara langsung."
                    : "To avoid signing into the wrong browser session, choose your GLC ID account explicitly."}
                </p>
              </div>
              <div className="account-popover-actions">
                <button
                  type="button"
                  className="btn-primary btn-sm account-action-btn"
                  onClick={() => {
                    setOpen(false);
                    onSignIn({ prompt: "login" });
                  }}
                >
                  {isId ? "Pilih / Masuk Akun GLC ID" : "Choose / Sign in to GLC ID"}
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm account-action-btn"
                  onClick={() => {
                    setOpen(false);
                    onSignIn({ useActiveSession: true });
                  }}
                >
                  {isId ? "Lanjutkan Sesi GLC Aktif" : "Continue Active GLC Session"}
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm account-action-btn"
                  onClick={() => {
                    setOpen(false);
                    onSignIn({ prompt: "create" });
                  }}
                >
                  {isId ? "Buat Akun GLC ID Gratis (500 MB) ↗" : "Create Free GLC ID (500 MB) ↗"}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
