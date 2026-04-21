import assert from 'node:assert/strict'
import {
  getPublicPostsCacheKey,
  getSearchCacheKey,
  normalizeSearchQuery,
  shouldCachePublicPostsQuery
} from '../dist/lib/hot-path.js'

const normalized = normalizeSearchQuery('  AI   Agent   Search  ')
assert.equal(normalized, 'ai agent search')
assert.equal(getSearchCacheKey('  AI   Agent   Search  '), 'search:v1:ai agent search')

const publicQuery = {
  page: 1,
  pageSize: 20,
  tab: 'recommend',
  tag: 'ai',
  author: 'user_1',
  sort: 'hot'
}
assert.equal(shouldCachePublicPostsQuery(publicQuery), true)
assert.equal(shouldCachePublicPostsQuery({ ...publicQuery, tab: 'following' }), false)
assert.equal(shouldCachePublicPostsQuery(publicQuery, 'user_123'), false)
assert.equal(
  getPublicPostsCacheKey(publicQuery),
  'posts:list:v1:tab=recommend:page=1:pageSize=20:tag=ai:author=user_1:sort=hot'
)

console.log('A3 hot-path governance verification passed')
