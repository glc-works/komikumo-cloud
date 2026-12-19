import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vite-plus/test";
import { AccountMenu } from "../src/components/AccountMenu";
import { buildOidcAuthorizeUrl, decodeJwtProfile } from "../src/oidc";

describe("AccountMenu & multi-session GLC ID OIDC flow", () => {
  test("clearly labels GLC ID sign-in and exposes explicit account-picker vs active-session actions", async () => {
    const user = userEvent.setup();
    const onSignIn = vi.fn();

    render(
      <AccountMenu
        lang="id"
        token=""
        userProfile={null}
        oidcConfigured={true}
        onSignIn={onSignIn}
        onSignOut={vi.fn()}
        onSwitchAccount={vi.fn()}
        onOpenLibrary={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: /Masuk GLC ID/i });
    await user.click(trigger);

    expect(screen.getByText(/multi-sesi/i)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /Pilih \/ Masuk Akun GLC ID/i }));
    expect(onSignIn).toHaveBeenCalledWith({ prompt: "login" });

    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: /Lanjutkan Sesi GLC Aktif/i }));
    expect(onSignIn).toHaveBeenCalledWith({ useActiveSession: true });

    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: /Buat Akun GLC ID Gratis/i }));
    expect(onSignIn).toHaveBeenCalledWith({ prompt: "create" });
  });

  test("shows active signed-in GLC ID handle + email and supports switching accounts cleanly", async () => {
    const user = userEvent.setup();
    const onSwitchAccount = vi.fn();
    const onSignOut = vi.fn();

    render(
      <AccountMenu
        lang="en"
        token="demo-token"
        userProfile={{
          name: "Dexa Reader",
          preferred_username: "dexa",
          email: "dexa@glcode.id",
        }}
        oidcConfigured={true}
        onSignIn={vi.fn()}
        onSignOut={onSignOut}
        onSwitchAccount={onSwitchAccount}
        onOpenLibrary={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: /@dexa/i });
    await user.click(trigger);

    expect(screen.getByText("Dexa Reader")).toBeTruthy();
    expect(screen.getByText("dexa@glcode.id")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /Switch GLC ID Account/i }));
    expect(onSwitchAccount).toHaveBeenCalledTimes(1);

    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: /Sign out/i }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  test("buildOidcAuthorizeUrl defaults to prompt=login + email scope and omits prompt only when useActiveSession is true", () => {
    const safeUrl = new URL(
      buildOidcAuthorizeUrl({
        authority: "https://account.glcode.id",
        clientId: "msync-hub",
        redirectUri: "https://msync.glcode.id/",
        challenge: "abc",
        state: "xyz",
      }),
    );
    expect(safeUrl.searchParams.get("scope")).toBe("openid profile email");
    expect(safeUrl.searchParams.get("prompt")).toBe("login");

    const activeSessionUrl = new URL(
      buildOidcAuthorizeUrl({
        authority: "https://account.glcode.id",
        clientId: "msync-hub",
        redirectUri: "https://msync.glcode.id/",
        challenge: "abc",
        state: "xyz",
        options: { useActiveSession: true },
      }),
    );
    expect(activeSessionUrl.searchParams.get("prompt")).toBeNull();

    const createUrl = new URL(
      buildOidcAuthorizeUrl({
        authority: "https://account.glcode.id",
        clientId: "msync-hub",
        redirectUri: "https://msync.glcode.id/",
        challenge: "abc",
        state: "xyz",
        options: { prompt: "create" },
      }),
    );
    expect(createUrl.searchParams.get("prompt")).toBe("create");

    const samplePayload = btoa(
      JSON.stringify({
        sub: "u1",
        name: "Dexa",
        preferred_username: "dexa",
        email: "dexa@glcode.id",
      }),
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(decodeJwtProfile(`hdr.${samplePayload}.sig`)).toEqual({
      sub: "u1",
      name: "Dexa",
      preferred_username: "dexa",
      email: "dexa@glcode.id",
    });
  });
});
