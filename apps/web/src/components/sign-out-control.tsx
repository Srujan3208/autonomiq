"use client";

import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function SignOutControl() {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const path = window.location.pathname;
    if (["/login", "/signup", "/forgot-password", "/reset-password"].includes(path)) return;
    let active = true;
    createClient().auth.getUser().then(({ data }) => {
      if (active) setVisible(Boolean(data.user));
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const signOut = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await createClient().auth.signOut();
      if (error) throw error;
      window.location.assign("/login");
    } catch {
      setBusy(false);
      window.alert("Unable to sign out. Please try again.");
    }
  };

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={busy}
      aria-label="Sign out of AUTONOMIQ"
      title="Sign out"
      style={{
        position: "fixed",
        zIndex: 45,
        left: 16,
        bottom: 16,
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        height: 36,
        padding: "0 12px",
        border: "1px solid #49313d",
        borderRadius: 8,
        background: "#17101b",
        color: "#f1a5b5",
        fontSize: 11,
        fontWeight: 600,
        cursor: busy ? "wait" : "pointer",
        opacity: busy ? 0.7 : 1,
      }}
    >
      <LogOut size={14} />
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}
