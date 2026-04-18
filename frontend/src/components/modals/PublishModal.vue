<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { DatasetApi, McpApi, ModelApi, PostApi, ServiceApi, SkillApi, ToolApi, VideoApi } from '@/api/endpoints'

const ui = useUiStore()
const router = useRouter()

const step = ref<'selector' | 'form'>('selector')
const kind = ref<'article' | 'video' | 'resource' | 'column' | 'service' | 'attachment'>('article')
const title = ref('')
const tags = ref('')
const content = ref('')
const cover = ref('')
const loading = ref(false)
const articleVisibility = ref<'public' | 'followers' | 'paid'>('public')
const articlePrice = ref('')
const videoUrl = ref('')
const resType = ref<'model' | 'dataset' | 'skill' | 'mcp' | 'other'>('model')
const resTagline = ref('')
const resPricing = ref<'free' | 'paid'>('free')
const resPrice = ref('')
const resLicense = ref('MIT')
const columnPricing = ref<'free' | 'paid' | 'mixed'>('free')
const columnFrequency = ref('每周至少1篇')
const columnPrice = ref('')
const svcType = ref('模型部署')
const svcPrice = ref('')
const attachDesc = ref('')

const kindConfig: Record<string, { icon: string; label: string; desc: string }> = {
  article:    { icon: '📝', label: '发布帖子 / 文章', desc: '技术博客、教程、经验分享' },
  video:      { icon: '🎬', label: '发布视频', desc: '技术讲解、项目演示' },
  resource:   { icon: '📦', label: '上架资源', desc: '模型、数据集、Skill' },
  column:     { icon: '📚', label: '创建专栏', desc: '付费/免费内容订阅' },
  service:    { icon: '💼', label: '发布服务', desc: '咨询、开发、培训' },
  attachment: { icon: '📁', label: '附件空间', desc: '上传项目文件资料' },
}

function selectKind(k: typeof kind.value) {
  kind.value = k
  step.value = 'form'
}

function reset() {
  step.value = 'selector'
  title.value = ''; tags.value = ''; content.value = ''; cover.value = ''
  videoUrl.value = ''; resTagline.value = ''; svcPrice.value = ''
  articlePrice.value = ''; columnPrice.value = ''; attachDesc.value = ''
  resPrice.value = ''; articleVisibility.value = 'public'
  resPricing.value = 'free'; columnPricing.value = 'free'
}

watch(() => ui.publishOpen, (v) => {
  if (!v) { reset(); return }
  if (ui.publishKind && ui.publishKind !== 'article') {
    kind.value = ui.publishKind as any
    step.value = 'form'
  } else {
    step.value = 'selector'
  }
})

function normalizeTags() {
  return tags.value.split(/[,，\s]+/).filter(Boolean)
}

function slugify(input: string) {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || `item-${Date.now().toString(36)}`
}

function resolvePostVisibility() {
  if (articleVisibility.value === 'public') return 'public'
  if (articleVisibility.value === 'followers') return 'unlisted'
  return 'private'
}

async function submit() {
  if (!title.value.trim()) { ui.toast('请填写标题', 'error'); return }
  loading.value = true
  try {
    const titleText = title.value.trim()
    const description = content.value.trim() || resTagline.value.trim() || attachDesc.value.trim() || '作者暂未补充更多说明。'
    const tagList = normalizeTags()

    if (kind.value === 'article' || kind.value === 'column') {
      const created = await PostApi.create({
        type: 'article',
        title: titleText,
        contentMarkdown: description,
        cover: cover.value || undefined,
        tags: tagList,
        category: kind.value === 'column' ? 'column' : undefined,
        visibility: resolvePostVisibility()
      } as any)
      ui.toast(kind.value === 'column' ? '专栏介绍页已创建，可继续在帖子中补充专栏内容' : '帖子已发布成功', 'success')
      ui.closePublish()
      router.push(`/post/${created.id}`)
      return
    }

    if (kind.value === 'video') {
      if (!videoUrl.value.trim()) {
        ui.toast('请先填写可访问的视频链接', 'error')
        return
      }
      const created = await VideoApi.create({
        title: titleText,
        description,
        cover: cover.value || undefined,
        videoUrl: videoUrl.value.trim(),
        tags: tagList
      })
      ui.toast('视频已发布，已同步进入社区内容流', 'success')
      ui.closePublish()
      router.push(`/video/${created.id}`)
      return
    }

    if (kind.value === 'resource') {
      let createdId = ''
      if (resType.value === 'model') {
        createdId = (await ModelApi.create({
          name: slugify(titleText),
          displayName: titleText,
          description,
          license: resLicense.value,
          size: 'unknown',
          tags: tagList
        })).id
      } else if (resType.value === 'dataset') {
        createdId = (await DatasetApi.create({
          name: titleText,
          description,
          size: 'unknown',
          license: resLicense.value,
          tags: tagList
        })).id
      } else if (resType.value === 'skill') {
        createdId = (await SkillApi.create({
          name: titleText,
          description,
          category: 'general',
          prompt: description,
          examples: [resTagline.value || `使用 ${titleText} 解决真实业务问题`],
          tags: tagList
        })).id
      } else if (resType.value === 'mcp') {
        createdId = (await McpApi.create({
          name: titleText,
          slug: slugify(titleText),
          description,
          url: cover.value || `https://example.com/${slugify(titleText)}`,
          capabilities: tagList.slice(0, 6),
          tags: tagList
        })).id
      } else {
        createdId = (await ToolApi.create({
          name: titleText,
          slug: slugify(titleText),
          tagline: resTagline.value || description.slice(0, 60),
          description,
          category: 'general',
          pricing: resPricing.value === 'paid' ? `¥${resPrice.value || '0'}` : 'free',
          url: cover.value || `https://example.com/${slugify(titleText)}`,
          tags: tagList,
          cover: cover.value || undefined,
          icon: 'https://placehold.co/128x128/png'
        })).id
      }
      ui.toast('资源已上架，已同步进入对应广场分类', 'success')
      ui.closePublish()
      router.push(`/plaza/${resType.value === 'other' ? 'tool' : resType.value}/${createdId}`)
      return
    }

    if (kind.value === 'service') {
      const created = await ServiceApi.create({
        title: titleText,
        description,
        category: svcType.value,
        price: Number(svcPrice.value || 0),
        cover: cover.value || undefined,
        tags: tagList,
        responseTime: '24小时内'
      } as any)
      ui.toast('服务已提交审核，审核通过后才会在服务市场展示', 'success')
      ui.closePublish()
      router.push('/profile?panel=create')
      return
    }

    ui.toast('附件空间真实上传链路下一步接入文件上传接口', 'warning')
  } catch (error: any) {
    ui.toast(error?.message || '发布失败，请检查字段', 'error')
  } finally { loading.value = false }
}

function saveDraft() { ui.toast('✅ 已保存为草稿', 'success'); ui.closePublish() }
function goEditor() { ui.closePublish(); router.push('/notes'); ui.toast('进入编辑器 ✏️', 'info') }
</script>

<template>
  <!-- 类型选择 -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'selector' }" @click.self="ui.closePublish()">
    <div class="mbox">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">🚀 选择发布类型</div>
      <div class="ms">选择你想要发布的内容类型</div>
      <div class="pub-guide">
        <div v-for="(cfg, k) in kindConfig" :key="k" class="pg-card" @click="selectKind(k as any)">
          <div style="font-size:28px; margin-bottom:8px">{{ cfg.icon }}</div>
          <div style="font-size:13px; font-weight:500; color:var(--tx); margin-bottom:3px">{{ cfg.label }}</div>
          <div style="font-size:11px; color:var(--tx3)">{{ cfg.desc }}</div>
        </div>
      </div>
    </div>
  </div>

  <!-- 文章 -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'form' && kind === 'article' }" @click.self="ui.closePublish()">
    <div class="mbox mbox-w">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">📝 发布文章</div><div class="ms">填写基本信息后进入编辑器</div>
      <span class="fl" style="margin-top:0">文章标题 *</span>
      <input class="fi" v-model="title" placeholder="给你的文章起个吸引人的标题" />
      <span class="fl">标签</span>
      <input class="fi" v-model="tags" placeholder="LLM, RAG, 微调... (逗号分隔)" />
      <span class="fl">封面图 URL</span>
      <input class="fi" v-model="cover" placeholder="https://..." />
      <span class="fl">可见性</span>
      <div style="display:flex; gap:7px; margin-top:4px; margin-bottom:12px">
        <div class="vis-opt" :class="{ on: articleVisibility === 'public' }" @click="articleVisibility = 'public'">🌐 公开</div>
        <div class="vis-opt" :class="{ on: articleVisibility === 'followers' }" @click="articleVisibility = 'followers'">👥 仅粉丝</div>
        <div class="vis-opt" :class="{ on: articleVisibility === 'paid' }" @click="articleVisibility = 'paid'">💰 付费阅读</div>
      </div>
      <template v-if="articleVisibility === 'paid'">
        <span class="fl">定价（¥）</span>
        <input class="fi" type="number" v-model="articlePrice" placeholder="9.9" style="margin-bottom:10px" />
      </template>
      <div style="display:flex; gap:7px; margin-top:16px; justify-content:flex-end">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-g btn-sm" @click="saveDraft()">存草稿</button>
        <button class="btn btn-p btn-sm" :disabled="!title" @click="goEditor()">进入编辑器 →</button>
      </div>
    </div>
  </div>

  <!-- 视频 -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'form' && kind === 'video' }" @click.self="ui.closePublish()">
    <div class="mbox mbox-w">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">🎬 发布视频</div><div class="ms">上传视频文件，AI 将自动审核内容</div>
      <div class="upload-zone" @click="ui.toast('选择视频文件...', 'info')">
        <div style="font-size:32px; margin-bottom:8px">🎬</div>
        <div style="font-size:12px; color:var(--tx2)">拖拽视频到此处，或点击选择</div>
        <div style="font-size:10px; color:var(--tx3); margin-top:4px">.mp4 .mov .avi · 最大 4GB</div>
      </div>
      <span class="fl">或填写视频链接</span>
      <input class="fi" v-model="videoUrl" placeholder="https://..." />
      <span class="fl">视频标题 *</span>
      <input class="fi" v-model="title" placeholder="吸引人的标题" />
      <span class="fl">简介</span>
      <textarea class="fi" style="height:60px" v-model="content" placeholder="视频内容简介..."></textarea>
      <span class="fl">标签</span>
      <input class="fi" v-model="tags" placeholder="LLM, 微调, 教程..." />
      <span class="fl">封面</span>
      <div style="display:flex; gap:8px; margin-top:4px">
        <div class="cover-thumb" @click="ui.toast('选择封面', 'info')">🖼</div>
        <div style="flex:1; font-size:10px; color:var(--tx3)">建议尺寸 1280×720<br>系统也可自动截取</div>
      </div>
      <div style="display:flex; gap:7px; margin-top:16px; justify-content:flex-end">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-p btn-sm" :disabled="loading || !title" @click="submit()">{{ loading ? '提交中…' : '提交审核' }}</button>
      </div>
    </div>
  </div>

  <!-- 资源 -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'form' && kind === 'resource' }" @click.self="ui.closePublish()">
    <div class="mbox mbox-w">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">📦 上架资源</div><div class="ms">填写基本信息，上传文件</div>
      <span class="fl" style="margin-top:0">资源标题 *</span>
      <input class="fi" v-model="title" placeholder="简洁描述你的资源" />
      <span class="fl">类型 *</span>
      <select class="fi" v-model="resType" style="-webkit-appearance:none">
        <option value="model">模型</option><option value="dataset">数据集</option>
        <option value="skill">Skill</option><option value="mcp">MCP</option><option value="other">其他</option>
      </select>
      <span class="fl">一句话描述 *</span>
      <input class="fi" v-model="resTagline" placeholder="用一句话介绍" />
      <span class="fl">详细说明（Markdown）</span>
      <textarea class="fi" style="height:60px" v-model="content" placeholder="功能、使用场景..."></textarea>
      <span class="fl">文件上传</span>
      <div class="upload-zone" @click="ui.toast('选择文件...', 'info')">
        <div style="font-size:24px; margin-bottom:6px">📁</div>
        <div style="font-size:11px; color:var(--tx2)">拖拽文件到此处，或点击选择</div>
        <div style="font-size:10px; color:var(--tx3)">.safetensors .bin .csv .json .zip</div>
      </div>
      <span class="fl">定价</span>
      <div style="display:flex; gap:7px; margin-top:4px; margin-bottom:8px">
        <div class="vis-opt" :class="{ on: resPricing === 'free' }" @click="resPricing = 'free'">🌐 免费</div>
        <div class="vis-opt" :class="{ on: resPricing === 'paid' }" @click="resPricing = 'paid'">💰 付费</div>
      </div>
      <template v-if="resPricing === 'paid'">
        <input class="fi" type="number" v-model="resPrice" placeholder="定价（¥）" style="margin-bottom:8px" />
      </template>
      <span class="fl">许可证</span>
      <select class="fi" v-model="resLicense" style="-webkit-appearance:none">
        <option>MIT</option><option>Apache 2.0</option><option>GPL-3.0</option>
        <option>CC BY 4.0</option><option>商业授权</option>
      </select>
      <span class="fl">标签</span>
      <input class="fi" v-model="tags" placeholder="LLM, PyTorch, ..." />
      <div style="display:flex; gap:7px; margin-top:14px; justify-content:flex-end">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-p btn-sm" :disabled="loading || !title" @click="submit()">{{ loading ? '提交中…' : '提交审核' }}</button>
      </div>
    </div>
  </div>

  <!-- 专栏 -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'form' && kind === 'column' }" @click.self="ui.closePublish()">
    <div class="mbox">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">📚 创建订阅专栏</div><div class="ms">打包知识内容，读者可免费或付费订阅</div>
      <span class="fl" style="margin-top:0">专栏名称 *</span>
      <input class="fi" v-model="title" placeholder="例：LLM 工程实践" />
      <span class="fl">简介 *</span>
      <textarea class="fi" style="height:60px" v-model="content" placeholder="专栏定位、目标读者..."></textarea>
      <span class="fl">定价方式</span>
      <div style="display:flex; gap:7px; margin-top:4px; margin-bottom:10px">
        <div class="vis-opt" :class="{ on: columnPricing === 'free' }" @click="columnPricing = 'free'">🌐 免费</div>
        <div class="vis-opt" :class="{ on: columnPricing === 'paid' }" @click="columnPricing = 'paid'">💰 付费订阅</div>
        <div class="vis-opt" :class="{ on: columnPricing === 'mixed' }" @click="columnPricing = 'mixed'">🔓 混合</div>
      </div>
      <template v-if="columnPricing !== 'free'">
        <span class="fl">月订阅价格（¥）</span>
        <input class="fi" type="number" v-model="columnPrice" placeholder="29.9" style="margin-bottom:10px" />
      </template>
      <span class="fl">更新承诺</span>
      <select class="fi" v-model="columnFrequency" style="-webkit-appearance:none">
        <option>每周至少1篇</option><option>每周至少2篇</option><option>不定期更新</option>
      </select>
      <div style="display:flex; gap:7px; margin-top:14px; justify-content:flex-end">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-p btn-sm" :disabled="loading || !title" @click="submit()">{{ loading ? '创建中…' : '创建专栏' }}</button>
      </div>
    </div>
  </div>

  <!-- 服务 -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'form' && kind === 'service' }" @click.self="ui.closePublish()">
    <div class="mbox">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">💼 发布服务</div><div class="ms">审核通过后上架服务市场</div>
      <span class="fl" style="margin-top:0">服务类型</span>
      <select class="fi" v-model="svcType" style="-webkit-appearance:none">
        <option>模型部署</option><option>AI开发</option><option>数据标注</option>
        <option>培训咨询</option><option>代码审查</option><option>其他</option>
      </select>
      <span class="fl">标题 *</span>
      <input class="fi" v-model="title" placeholder="例：LLM微调1v1辅导" />
      <span class="fl">详情 *</span>
      <textarea class="fi" style="height:70px" v-model="content" placeholder="服务内容、交付物、你的资质..."></textarea>
      <span class="fl">定价（¥）</span>
      <input class="fi" type="number" v-model="svcPrice" placeholder="299" />
      <span class="fl">标签</span>
      <input class="fi" v-model="tags" placeholder="LLM, 微调, 咨询..." />
      <div style="display:flex; gap:7px; margin-top:14px; justify-content:flex-end">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-p btn-sm" :disabled="loading || !title" @click="submit()">{{ loading ? '提交中…' : '提交审核' }}</button>
      </div>
    </div>
  </div>

  <!-- 附件 -->
  <div class="mo" :class="{ open: ui.publishOpen && step === 'form' && kind === 'attachment' }" @click.self="ui.closePublish()">
    <div class="mbox">
      <button class="mc" @click="ui.closePublish()">✕</button>
      <div class="mt">📁 附件空间</div><div class="ms">上传项目文件、资料、代码压缩包</div>
      <div class="upload-zone" @click="ui.toast('选择文件...', 'info')">
        <div style="font-size:32px; margin-bottom:8px">📁</div>
        <div style="font-size:12px; color:var(--tx2)">拖拽文件到此处，或点击选择</div>
        <div style="font-size:10px; color:var(--tx3); margin-top:4px">支持所有格式 · 最大 500MB</div>
      </div>
      <span class="fl">文件名称 *</span>
      <input class="fi" v-model="title" placeholder="文件名称" />
      <span class="fl">描述</span>
      <textarea class="fi" style="height:50px" v-model="attachDesc" placeholder="文件说明..."></textarea>
      <div style="display:flex; gap:7px; margin-top:14px; justify-content:flex-end">
        <button class="btn btn-g btn-sm" @click="ui.closePublish()">取消</button>
        <button class="btn btn-p btn-sm" :disabled="loading || !title" @click="submit()">{{ loading ? '上传中…' : '上传文件' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pub-guide { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; margin-top: 6px; }
.pg-card { background: var(--s1); border: .5px solid var(--bd); border-radius: 10px; padding: 14px 12px; cursor: pointer; transition: all .15s; text-align: left; }
.pg-card:hover { border-color: rgba(212,132,74,.5); background: var(--ad); }
.vis-opt { flex: 1; text-align: center; padding: 8px; border-radius: 8px; background: var(--s1); border: .5px solid var(--bd); font-size: 11px; color: var(--tx2); cursor: pointer; transition: all .12s; }
.vis-opt.on { background: var(--ad); border-color: rgba(212,132,74,.5); color: var(--al); }
.upload-zone { border: 2px dashed var(--bd2); border-radius: 9px; padding: 18px; text-align: center; cursor: pointer; margin-top: 4px; margin-bottom: 12px; transition: border-color .15s; }
.upload-zone:hover { border-color: var(--amber); }
.cover-thumb { width: 120px; height: 68px; border: 1px dashed var(--bd2); border-radius: 6px; display: flex; align-items: center; justify-content: center; font-size: 20px; cursor: pointer; transition: border-color .15s; }
.cover-thumb:hover { border-color: var(--amber); }
</style>
