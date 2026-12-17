export interface SupabaseErrorLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

export function isMissingTableError(error: SupabaseErrorLike | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') {
    return true;
  }
  const msg = `${error.message ?? ''} ${error.details ?? ''}`.toLowerCase();
  return (
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

export function getReadableSupabaseError(
  error: SupabaseErrorLike | null | undefined,
  fallback = 'Something went wrong while communicating with Supabase.'
): string {
  if (!error) return fallback;

  if (isMissingTableError(error)) {
    return 'Database tables from migration 0002_mvp_feed_library_pwa.sql are not installed yet.';
  }

  switch (error.code) {
    case '23505':
      return 'That handle, slug, or record already exists. Try a different value.';
    case '42501':
      return 'Permission denied. Please sign in and verify you own this resource.';
    case '23514':
      return 'One or more fields did not meet database format requirements.';
    case '23503':
      return 'Referenced series, creator, or episode record could not be found.';
    default:
      return error.message?.trim() || fallback;
  }
}
