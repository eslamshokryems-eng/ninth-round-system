"use client";

import { useEffect, useState } from "react";
import { getIdentityModule } from "./composition-root";
import { useAuthStore } from "../features/auth/store";

/**
 * true when the signed-in user has the given permission (the same has_permission() check the database's RLS uses;
 * Super Admin always passes). false while loading or when there is no session. Used to show Export to Excel only to
 * users allowed to see that data.
 */
export function usePermission(key: string): boolean {
  const profileId = useAuthStore((state) => state.profileId);
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (!profileId) { setAllowed(false); return; }
    let alive = true;
    void getIdentityModule().checkPermission.execute(key).then((r) => { if (alive) setAllowed(r.isOk && r.value === true); });
    return () => { alive = false; };
  }, [profileId, key]);
  return allowed;
}
