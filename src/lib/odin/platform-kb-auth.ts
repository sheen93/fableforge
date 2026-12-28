import { hasAnyCapability } from '@/lib/auth/staff-capabilities';
import type { StaffSessionContext } from '@/lib/types/ops-rbac.types';

export function checkPlatformKbStaffPermission(
  session: StaffSessionContext
): { allowed: boolean; status: 200 | 401 | 403; error?: string } {
  if (!session.isAuthenticated || !session.userId || !session.email) {
    return {
      allowed: false,
      status: 401,
      error: 'Sign in with an authorized staff account to continue.',
    };
  }
  const allowed = hasAnyCapability(session, [
    'system:gpu_finops',
    'system:migrations',
  ]);
  if (!allowed) {
    return {
      allowed: false,
      status: 403,
      error: 'Requires system:gpu_finops or system:migrations staff capability.',
    };
  }
  return { allowed: true, status: 200 };
}
