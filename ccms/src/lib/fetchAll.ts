const PAGE = 1000

interface Page<T> { data: T[] | null; error: { message: string } | null }

/**
 * Supabase returns at most 1,000 rows per request, which would quietly leave
 * gifts out of a total. This keeps asking until it has every row. The query
 * must end in a unique order (e.g. by id) so no row is skipped or repeated.
 */
export async function fetchAll<T>(query: (from: number, to: number) => PromiseLike<Page<T>>): Promise<Page<T>> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1)
    if (error) return { data: null, error }
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return { data: rows, error: null }
  }
}
