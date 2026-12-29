import { useState } from "react";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@glc-works/glui";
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
  const isId = lang === "id";
  const oidcHost = getOidcHostLabel();

  if (!token && !oidcConfigured) {
    return null;
  }

  const account = formatAccountLabel(userProfile);

  return (
    <div className="account-menu-wrap">
      <Popover open={open} onOpenChange={setOpen}>
        {token ? (
          <PopoverTrigger
            className="btn-ghost btn-sm header-auth-btn account-trigger-btn glui-tactile"
            title={`${account.displayName} (${account.secondary})`}
          >
            <span className="account-avatar" aria-hidden="true">
              {account.initial}
            </span>
            <span className="account-trigger-label">{account.shortLabel}</span>
            <span className="account-caret" aria-hidden="true">
              ▾
            </span>
          </PopoverTrigger>
        ) : (
          <PopoverTrigger className="btn-primary btn-sm header-auth-btn account-trigger-btn glui-tactile">
            <span>{isId ? "Masuk GL ID" : "GL ID Sign in"}</span>
            <span className="account-caret" aria-hidden="true">
              ▾
            </span>
          </PopoverTrigger>
        )}

        <PopoverContent
          align="end"
          sideOffset={8}
          aria-label={isId ? "Menu Akun GL ID" : "GL ID Account Menu"}
          className="account-popover"
        >
          {token ? (
            <>
              <div className="account-identity-box">
                <p className="account-kicker">
                  {isId ? "SESI GL ID AKTIF" : "ACTIVE GL ID SESSION"}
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
                <Button
                  variant="secondary"
                  size="sm"
                  className="account-action-btn w-full justify-start"
                  onClick={() => {
                    setOpen(false);
                    onOpenLibrary();
                  }}
                >
                  {isId ? "Buka Pustakaku" : "Open My Library"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="account-action-btn w-full justify-start"
                  onClick={() => {
                    setOpen(false);
                    onSwitchAccount();
                  }}
                >
                  {isId ? "Ganti Akun GL ID" : "Switch GL ID Account"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="account-action-btn account-signout-btn w-full justify-start"
                  onClick={() => {
                    setOpen(false);
                    onSignOut();
                  }}
                >
                  {isId ? "Keluar" : "Sign out"}
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="account-identity-box">
                <p className="account-kicker">GL ID · {oidcHost}</p>
                <strong className="account-identity-name">
                  {isId ? "Masuk dengan Akun GL ID" : "Sign in with GL ID"}
                </strong>
                <p className="account-helper-note">
                  {isId
                    ? "Untuk menghindari salah login saat multi-sesi di browser, pilih akun GL ID secara langsung."
                    : "To avoid signing into the wrong browser session, choose your GL ID account explicitly."}
                </p>
              </div>
              <div className="account-popover-actions">
                <Button
                  variant="primary"
                  size="sm"
                  className="account-action-btn w-full justify-start"
                  onClick={() => {
                    setOpen(false);
                    onSignIn({ prompt: "login" });
                  }}
                >
                  {isId ? "Pilih / Masuk Akun GL ID" : "Choose / Sign in to GL ID"}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="account-action-btn w-full justify-start"
                  onClick={() => {
                    setOpen(false);
                    onSignIn({ useActiveSession: true });
                  }}
                >
                  {isId ? "Lanjutkan Sesi GL ID Aktif" : "Continue Active GL ID Session"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="account-action-btn w-full justify-start"
                  onClick={() => {
                    setOpen(false);
                    onSignIn({ prompt: "create" });
                  }}
                >
                  {isId ? "Buat Akun GL ID Gratis (500 MB) ↗" : "Create Free GL ID (500 MB) ↗"}
                </Button>
              </div>
            </>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
