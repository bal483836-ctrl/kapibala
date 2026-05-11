export type PublicPostsQuery = {
  page: number
  pageSize: number
  tab: 'recommend' | 'following' | 'latest' | 'featured' | 'video' | 'hot'
  tag?: string
  author?: string
  sort?: 'latest' | 'hot' | 'featured'
}

export function normalizeSearchQuery(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase()
}

export function getSearchCacheKey(query: string): string {
  return `search:v1:${normalizeSearchQuery(query)}`
}

export function shouldCachePublicPostsQuery(query: PublicPostsQuery, userId?: string): boolean {
  if (userId) return false
  if (query.tab === 'following') return false
  return true
}

export function getPublicPostsCacheKey(query: PublicPostsQuery): string {
  return [
    'posts:list:v1',
    `tab=${query.tab}`,
    `page=${query.page}`,
    `pageSize=${query.pageSize}`,
    `tag=${query.tag ?? ''}`,
    `author=${query.author ?? ''}`,
    `sort=${query.sort ?? ''}`
  ].join(':')
}

/** Invalidate all search result caches that may contain a given query term.
 *  Call after content changes (post publish/delete, note publish) to avoid stale FTS results. */
export function getSearchSuggestCacheKey(query: string): string {
  return `search:suggest:${normalizeSearchQuery(query)}`
}

export const SEARCH_TRENDING_CACHE_KEY = 'search:trending:v1'
