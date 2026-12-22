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
    msg.includes('relation') && msg.includes('does not exist')
  ) || msg.includes('could not find the table');
}

export function isMissingColumnError(error: SupabaseErrorLike | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '42703' || error.code === 'PGRST204') {
    return true;
  }
  const msg = `${error.message ?? ''} ${error.details ?? ''}`.toLowerCase();
  return (
    /column .* does not exist/.test(msg) ||
    /could not find the .* column/.test(msg)
  );
}

export function isMissingSchemaError(error: SupabaseErrorLike | null | undefined): boolean {
  if (!error) return false;
  if (isMissingTableError(error) || isMissingColumnError(error)) {
    return true;
  }
  if (error.code === '42883' || error.code === 'PGRST202') {
    return true;
  }
  const msg = `${error.message ?? ''} ${error.details ?? ''}`.toLowerCase();
  return msg.includes('does not exist') || msg.includes('schema cache');
}

export function getReadableSupabaseError(
  error: SupabaseErrorLike | null | undefined,
  fallback = 'Something went wrong while communicating with Supabase.'
): string {
  if (!error) return fallback;

  if (isMissingColumnError(error)) {
    return 'Migration 0003_class_system_and_curator_controls.sql columns are not installed in Postgres yet.';
  }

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
