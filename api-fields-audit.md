# Backend API Fields Audit

## POST /models (resources.ts:682)
Backend Zod schema:
- name: string, min(2), max(100) ✅ REQUIRED
- displayName: string, min(2), max(200) ✅ REQUIRED
- description: string, max(5000) ✅ REQUIRED
- parameters: string, optional
- context: string, optional
- license: string, default('MIT')
- repoUrl: string.url(), optional
- modality: string, optional
- tags: array(string), default([])

Frontend ModelApi.create:
- name, displayName, description, framework?, license?, size?, downloadsCount?, likesCount?, tags?
Issues: frontend sends `framework` (not in backend), `size` (not in backend). Backend expects `parameters`, `context`, `modality`.

## POST /datasets (resources.ts:724)
Backend Zod schema:
- name: string, min(2), max(100) ✅ REQUIRED
- description: string, max(5000) ✅ REQUIRED
- size: string, default('unknown')
- format: string, optional
- license: string, default('CC-BY-4.0')
- tags: array(string), default([])

Frontend DatasetApi.create:
- name, description, size?, license?, downloadsCount?, likesCount?, tags?
Issues: frontend sends `downloadsCount`, `likesCount` (not in backend). Backend accepts `format`.

## POST /skills (resources.ts:761)
Backend Zod schema:
- name: string, min(2), max(100) ✅ REQUIRED
- description: string, max(5000) ✅ REQUIRED
- category: string, default('general')
- prompt: string, optional
- examples: array(string), default([])
- tags: array(string), default([])

Frontend SkillApi.create:
- name, description, category?, prompt (required in type!), examples?, tags?
Issues: frontend type says prompt is required, backend says optional. OK.

## POST /mcp (resources.ts:808)
Backend Zod schema:
- name: string, min(2), max(100) ✅ REQUIRED
- slug: string, min(2), max(100) ✅ REQUIRED
- description: string, max(5000) ✅ REQUIRED
- url: string.url(), optional
- capabilities: array(string), default([])
- tags: array(string), default([])

Frontend McpApi.create:
- name, slug, description, url (required in type!), capabilities?, tags?
Issues: frontend type says url is required, backend says optional. OK.

## POST /services (services.ts:6)
Backend Zod schema:
- title: string, min(1), max(100) ✅ REQUIRED
- description: string, min(10), max(5000) ✅ REQUIRED
- category: string, default('other')
- price: number, positive(), max(99999) ✅ REQUIRED
- cover: string.url(), optional
- tags: array(string), default([])
- responseTime: string, optional

Frontend ServiceApi.create:
- title, description, category?, price, cover?, tags?, responseTime?
Issues: frontend sends `images` (not in backend schema!). Need to send first image as `cover`.

## POST /videos (resources.ts:890)
Backend Zod schema:
- title: string, min(2), max(200) ✅ REQUIRED
- description: string, max(5000), optional
- cover: string, optional
- duration: number.int().min(0), default(0)
- playUrl: string.url(), optional
- tags: array(string), default([])

Frontend VideoApi.create:
- title, description?, cover?, videoUrl, durationSec?, tags?
Issues: frontend sends `videoUrl` but backend expects `playUrl`. Frontend sends `durationSec` but backend expects `duration`.

## POST /ideas (resources.ts:1076)
Backend body:
- name ✅ REQUIRED
- slug?, tagline?, description ✅ REQUIRED
- category?, tags?, sdk?, embedUrl?, repoUrl?, cover?, icon?, license?, hardware?
- introHeading?, introParagraphs?, features?, usageSections?

Frontend IdeaApi.create: matches well.

## POST /posts (need to check)
Frontend PostApi.create sends PublishPayload to /posts
