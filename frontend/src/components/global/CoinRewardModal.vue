<!-- 中文：全局打赏/投币弹窗。选择金额并向作者发起打赏。 -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { WalletApi } from '@/api/endpoints'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'

const props = withDefaults(defineProps<{
  modelValue: boolean
  loading?: boolean
  targetTitle: string
  targetSubtitle?: string
  targetIcon?: string
  targetAccent?: string
  defaultTier?: number
}>(), {
  loading: false,
  targetSubtitle: '',
  targetIcon: '🪙',
  targetAccent: 'linear-gradient(135deg, rgba(255, 133, 78, .28), rgba(255, 201, 93, .14))',
  defaultTier: 2,
})

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'confirm', value: { points: number; amount: number; message: string }): void
}>()

const router = useRouter()
const auth = useAuthStore()
const ui = useUiStore()

const selectedTier = ref<'2' | '5' | 'more'>('2')
const message = ref('')
const moreValue = ref('10')
const balanceVisible = ref(false)
const loadingBalance = ref(false)
const wallet = ref({ points: 0, cash: 0, frozen: 0 })
const rainCoins = Array.from({ length: 10 }, (_, index) => index)

const selectedPoints = computed(() => {
  if (selectedTier.value === '2') return 2
  if (selectedTier.value === '5') return 5
  return Math.max(10, Math.min(999, Number(moreValue.value) || 10))
})

const selectedText = computed(() => `${selectedPoints.value} 币`)
const maskedCash = computed(() => balanceVisible.value ? `¥${Number(wallet.value.cash || 0).toFixed(2)}` : '¥ ••••')
const maskedPoints = computed(() => balanceVisible.value ? `${wallet.value.points} 币` : '••• 币')

function close() {
  emit('update:modelValue', false)
}

async function loadWallet() {
  if (!auth.isLoggedIn) return
  try {
    loadingBalance.value = true
    const data = await WalletApi.balance()
    wallet.value = {
      points: Number(data.points || 0),
      cash: Number(data.cash || 0),
      frozen: Number(data.frozen || 0),
    }
  } catch (error: any) {
    ui.toast(error?.message || '钱包余额加载失败', 'warning')
  } finally {
    loadingBalance.value = false
  }
}

watch(() => props.modelValue, async (open) => {
  if (!open) return
  selectedTier.value = props.defaultTier >= 10 ? 'more' : props.defaultTier >= 5 ? '5' : '2'
  moreValue.value = String(Math.max(props.defaultTier, 10))
  message.value = ''
  balanceVisible.value = false
  await loadWallet()
})

async function goWallet() {
  close()
  try {
    await router.push({ path: '/profile', query: { tab: 'wallet' } })
  } catch {
    ui.toast('请前往个人中心的钱包页充值', 'info')
  }
}

function confirmReward() {
  emit('confirm', {
    points: selectedPoints.value,
    amount: 0,
    message: message.value.trim(),
  })
}
</script>

<template>
  <Teleport to="body">
    <transition name="coin-modal-pop">
      <div v-if="modelValue" class="coin-modal-overlay" @click.self="close">
        <div class="coin-modal-box">
          <button class="coin-modal-close" @click="close">✕</button>

          <div class="coin-modal-head">
            <div class="coin-modal-badge">💰</div>
            <div class="coin-modal-title">投币支持</div>
          </div>

          <div class="coin-wallet-panel">
            <div>
              <div class="coin-wallet-label-row">
                <span class="coin-wallet-label">钱包余额</span>
                <button class="coin-wallet-toggle" @click="balanceVisible = !balanceVisible">
                  {{ balanceVisible ? '隐藏' : '显示' }}
                </button>
              </div>
              <div class="coin-wallet-amount">{{ loadingBalance ? '同步中...' : maskedCash }}</div>
              <div class="coin-wallet-points">可用投币：{{ loadingBalance ? '同步中...' : maskedPoints }}</div>
            </div>
            <button class="coin-wallet-recharge" @click="goWallet">去充值</button>
          </div>

          <div class="coin-target-card">
            <div class="coin-target-icon" :style="{ background: targetAccent }">{{ targetIcon }}</div>
            <div class="coin-target-copy">
              <div class="coin-target-title">{{ targetTitle }}</div>
              <div class="coin-target-subtitle">{{ targetSubtitle || '为喜欢的内容投币支持一下' }}</div>
            </div>
          </div>

          <div class="coin-section-title">选择投币金额</div>

          <div class="coin-tier-grid">
            <button class="coin-tier coin-tier-two" :class="{ on: selectedTier === '2' }" @click="selectedTier = '2'">
              <div class="coin-tier-visual">
                <span class="coin-disc coin-disc-lg">¥</span>
              </div>
              <div class="coin-tier-price">2 币</div>
            </button>

            <button class="coin-tier coin-tier-five" :class="{ on: selectedTier === '5' }" @click="selectedTier = '5'">
              <div class="coin-tier-visual coin-stack">
                <span class="coin-disc coin-stack-item a">¥</span>
                <span class="coin-disc coin-stack-item b">¥</span>
                <span class="coin-disc coin-stack-item c">¥</span>
                <span class="coin-disc coin-stack-item d">¥</span>
                <span class="coin-disc coin-stack-item e">¥</span>
              </div>
              <div class="coin-tier-price">5 币</div>
            </button>

            <button class="coin-tier coin-tier-more" :class="{ on: selectedTier === 'more' }" @click="selectedTier = 'more'">
              <div class="coin-tier-visual coin-rain-stage">
                <span class="coin-more-sparkle">✦</span>
                <span v-for="coin in rainCoins" :key="coin" class="coin-rain-drop">¥</span>
              </div>
              <div class="coin-tier-price">更多</div>
            </button>
          </div>

          <div v-if="selectedTier === 'more'" class="coin-more-box">
            <div class="coin-more-label">自定义投币数量</div>
            <input v-model="moreValue" class="coin-more-input" type="number" min="10" max="999" placeholder="至少 10 币" />
          </div>

          <textarea
            v-model="message"
            class="coin-message"
            maxlength="120"
            placeholder="留言（选填）"
          />

          <div class="coin-modal-foot">
            <div class="coin-total">本次投币：<span>{{ selectedText }}</span></div>
            <div class="coin-foot-actions">
              <button class="coin-foot-btn coin-foot-btn-ghost" @click="close">取消</button>
              <button class="coin-foot-btn coin-foot-btn-primary" :disabled="loading" @click="confirmReward">
                {{ loading ? '投币中...' : '确认投币' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </transition>
  </Teleport>
</template>

<style scoped>
.coin-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(0, 0, 0, .56);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.coin-modal-box {
  width: min(100%, 640px);
  background: linear-gradient(180deg, rgba(24, 21, 19, .98), rgba(18, 16, 15, .98));
  border: .5px solid rgba(255, 180, 110, .16);
  border-radius: 22px;
  padding: 26px 28px 18px;
  position: relative;
  box-shadow: 0 28px 90px rgba(0, 0, 0, .45);
}

.coin-modal-close {
  position: absolute;
  top: 18px;
  right: 18px;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: var(--tx3);
  cursor: pointer;
  transition: all .18s;
}

.coin-modal-close:hover {
  background: rgba(255, 255, 255, .04);
  color: var(--tx);
}

.coin-modal-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 22px;
}

.coin-modal-badge {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  background: linear-gradient(135deg, rgba(255, 197, 102, .2), rgba(255, 145, 70, .14));
}

.coin-modal-title {
  font-size: 18px;
  line-height: 1.1;
  font-weight: 700;
  color: var(--tx);
}

.coin-wallet-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  background: linear-gradient(135deg, rgba(56, 38, 24, .72), rgba(39, 31, 24, .92));
  border: .5px solid rgba(255, 174, 95, .18);
  border-radius: 18px;
  padding: 18px 20px;
  margin-bottom: 18px;
}

.coin-wallet-label-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.coin-wallet-label {
  font-size: 12px;
  color: var(--tx3);
}

.coin-wallet-toggle {
  border: none;
  background: transparent;
  color: rgba(255, 195, 112, .82);
  font-size: 11px;
  cursor: pointer;
  padding: 0;
}

.coin-wallet-amount {
  font-size: 22px;
  line-height: 1.1;
  font-weight: 700;
  color: #f6b16d;
  margin-bottom: 4px;
}

.coin-wallet-points {
  font-size: 11px;
  color: var(--tx2);
}

.coin-wallet-recharge {
  min-width: 92px;
  height: 38px;
  border-radius: 10px;
  border: .5px solid var(--bd2);
  background: rgba(255, 255, 255, .03);
  color: var(--tx2);
  cursor: pointer;
  transition: all .18s;
}

.coin-wallet-recharge:hover {
  border-color: rgba(255, 174, 95, .28);
  color: var(--tx);
}

.coin-target-card {
  display: flex;
  align-items: center;
  gap: 14px;
  background: rgba(255, 255, 255, .03);
  border: .5px solid var(--bd);
  border-radius: 16px;
  padding: 14px 16px;
  margin-bottom: 22px;
}

.coin-target-icon {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28px;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.08);
}

.coin-target-copy {
  min-width: 0;
  flex: 1;
}

.coin-target-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--tx);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.coin-target-subtitle {
  margin-top: 2px;
  font-size: 11px;
  color: var(--tx3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.coin-section-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--tx);
  margin-bottom: 14px;
}

.coin-tier-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 16px;
}

.coin-tier {
  position: relative;
  overflow: hidden;
  min-height: 118px;
  border-radius: 18px;
  border: .5px solid rgba(255,255,255,.08);
  background: rgba(255,255,255,.03);
  cursor: pointer;
  transition: transform .18s ease, border-color .18s ease, background .18s ease, box-shadow .18s ease;
  padding: 14px 10px 12px;
}

.coin-tier:hover {
  transform: translateY(-2px);
  border-color: rgba(255, 177, 92, .26);
  background: rgba(255,255,255,.04);
}

.coin-tier.on {
  border-color: rgba(255, 162, 72, .5);
  background: linear-gradient(180deg, rgba(92, 57, 26, .42), rgba(47, 36, 29, .72));
  box-shadow: inset 0 0 0 1px rgba(255, 170, 88, .14);
}

.coin-tier-visual {
  position: relative;
  height: 54px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 10px;
}

.coin-tier-price {
  font-size: 16px;
  line-height: 1.1;
  font-weight: 700;
  color: var(--tx);
}

.coin-disc {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(circle at 30% 28%, #ffe498, #ffc54b 55%, #f1a62f 100%);
  color: rgba(140, 77, 14, .9);
  font-size: 14px;
  font-weight: 700;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.45), 0 6px 12px rgba(241, 166, 47, .18);
}

.coin-disc-lg {
  width: 38px;
  height: 38px;
}

.coin-tier-two:hover .coin-disc-lg,
.coin-tier-two.on .coin-disc-lg {
  animation: coin-hop .65s cubic-bezier(.32, 1.4, .52, 1) infinite alternate;
}

.coin-stack {
  width: 74px;
  margin: 0 auto;
}

.coin-stack-item {
  position: absolute;
  width: 25px;
  height: 25px;
  font-size: 11px;
}

.coin-stack-item.a { left: 4px; top: 18px; }
.coin-stack-item.b { left: 17px; top: 11px; }
.coin-stack-item.c { left: 30px; top: 20px; }
.coin-stack-item.d { left: 42px; top: 10px; }
.coin-stack-item.e { left: 23px; top: 0; }

.coin-tier-five:hover .coin-stack-item,
.coin-tier-five.on .coin-stack-item {
  animation: coin-stack-bob .8s ease-in-out infinite;
}

.coin-tier-five:hover .coin-stack-item.b,
.coin-tier-five.on .coin-stack-item.b,
.coin-tier-five:hover .coin-stack-item.d,
.coin-tier-five.on .coin-stack-item.d {
  animation-delay: .12s;
}

.coin-tier-five:hover .coin-stack-item.c,
.coin-tier-five.on .coin-stack-item.c {
  animation-delay: .18s;
}

.coin-rain-stage {
  overflow: hidden;
}

.coin-more-sparkle {
  font-size: 26px;
  color: #ffd06b;
  filter: drop-shadow(0 2px 8px rgba(255, 189, 88, .26));
}

.coin-rain-drop {
  position: absolute;
  top: -22px;
  color: rgba(255, 204, 104, .9);
  font-size: 12px;
  opacity: 0;
}

.coin-rain-drop:nth-child(2) { left: 10%; animation-delay: 0s; }
.coin-rain-drop:nth-child(3) { left: 24%; animation-delay: .08s; }
.coin-rain-drop:nth-child(4) { left: 38%; animation-delay: .16s; }
.coin-rain-drop:nth-child(5) { left: 52%; animation-delay: .24s; }
.coin-rain-drop:nth-child(6) { left: 64%; animation-delay: .12s; }
.coin-rain-drop:nth-child(7) { left: 74%; animation-delay: .28s; }
.coin-rain-drop:nth-child(8) { left: 84%; animation-delay: .2s; }
.coin-rain-drop:nth-child(9) { left: 18%; animation-delay: .36s; }
.coin-rain-drop:nth-child(10) { left: 46%; animation-delay: .42s; }
.coin-rain-drop:nth-child(11) { left: 68%; animation-delay: .48s; }

.coin-tier-more:hover .coin-more-sparkle,
.coin-tier-more.on .coin-more-sparkle {
  animation: sparkle-pop .75s ease-in-out infinite alternate;
}

.coin-tier-more:hover .coin-rain-drop,
.coin-tier-more.on .coin-rain-drop {
  animation: coin-rain 1s linear infinite;
}

.coin-more-box {
  background: rgba(255,255,255,.03);
  border: .5px solid var(--bd);
  border-radius: 14px;
  padding: 12px 14px;
  margin-bottom: 12px;
}

.coin-more-label {
  font-size: 11px;
  color: var(--tx3);
  margin-bottom: 8px;
}

.coin-more-input,
.coin-message {
  width: 100%;
  background: rgba(255,255,255,.04);
  border: .5px solid var(--bd);
  border-radius: 14px;
  color: var(--tx);
  outline: none;
  transition: border-color .18s ease, background .18s ease;
  font-family: var(--fn);
}

.coin-more-input {
  height: 42px;
  padding: 0 14px;
  font-size: 13px;
}

.coin-message {
  min-height: 56px;
  padding: 12px 14px;
  resize: vertical;
  font-size: 13px;
  margin-bottom: 16px;
}

.coin-more-input:focus,
.coin-message:focus {
  border-color: rgba(255, 173, 82, .32);
  background: rgba(255,255,255,.05);
}

.coin-modal-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-top: 16px;
  border-top: .5px solid rgba(255,255,255,.07);
}

.coin-total {
  font-size: 13px;
  color: var(--tx2);
}

.coin-total span {
  color: #f8b067;
  font-weight: 700;
  margin-left: 4px;
}

.coin-foot-actions {
  display: flex;
  gap: 10px;
}

.coin-foot-btn {
  min-width: 88px;
  height: 38px;
  border-radius: 10px;
  border: none;
  cursor: pointer;
  transition: transform .18s ease, opacity .18s ease, background .18s ease;
}

.coin-foot-btn:hover {
  transform: translateY(-1px);
}

.coin-foot-btn-ghost {
  background: rgba(255,255,255,.05);
  border: .5px solid var(--bd);
  color: var(--tx2);
}

.coin-foot-btn-primary {
  background: linear-gradient(180deg, #f2a356, #dd8740);
  color: #201106;
  font-weight: 700;
}

.coin-foot-btn:disabled {
  opacity: .6;
  cursor: not-allowed;
  transform: none;
}

.coin-modal-pop-enter-active,
.coin-modal-pop-leave-active {
  transition: opacity .18s ease;
}

.coin-modal-pop-enter-active .coin-modal-box,
.coin-modal-pop-leave-active .coin-modal-box {
  transition: transform .24s ease, opacity .24s ease;
}

.coin-modal-pop-enter-from,
.coin-modal-pop-leave-to {
  opacity: 0;
}

.coin-modal-pop-enter-from .coin-modal-box,
.coin-modal-pop-leave-to .coin-modal-box {
  transform: translateY(10px) scale(.97);
  opacity: 0;
}

@keyframes coin-hop {
  0% { transform: translateY(0) scale(1) rotate(0deg); }
  100% { transform: translateY(-8px) scale(1.05) rotate(-5deg); }
}

@keyframes coin-stack-bob {
  0%, 100% { transform: translateY(0) rotate(0deg); }
  50% { transform: translateY(-5px) rotate(-6deg); }
}

@keyframes sparkle-pop {
  0% { transform: scale(1) rotate(0deg); }
  100% { transform: scale(1.12) rotate(10deg); }
}

@keyframes coin-rain {
  0% { transform: translateY(-20px) scale(.9) rotate(0deg); opacity: 0; }
  18% { opacity: 1; }
  100% { transform: translateY(72px) scale(1.05) rotate(18deg); opacity: 0; }
}

@media (max-width: 720px) {
  .coin-modal-box {
    padding: 22px 18px 16px;
    border-radius: 18px;
  }

  .coin-wallet-panel,
  .coin-modal-foot {
    flex-direction: column;
    align-items: stretch;
  }

  .coin-tier-grid {
    grid-template-columns: 1fr;
  }

  .coin-foot-actions {
    width: 100%;
  }

  .coin-foot-btn {
    flex: 1;
  }
}
</style>

<style>
/* ── CoinRewardModal Light 主题覆盖（非 scoped，因为 Teleport 到 body） ── */
:root[data-theme='light'] .coin-modal-overlay {
  background: rgba(120, 110, 100, .32);
}

:root[data-theme='light'] .coin-modal-box {
  background: linear-gradient(180deg, rgba(255, 252, 247, .99), rgba(247, 241, 233, .99));
  border-color: rgba(201, 120, 82, .18);
  box-shadow: 0 28px 90px rgba(112, 101, 89, .18);
}

:root[data-theme='light'] .coin-modal-close {
  color: var(--tx2);
}

:root[data-theme='light'] .coin-modal-close:hover {
  background: rgba(112, 101, 89, .08);
  color: var(--tx);
}

:root[data-theme='light'] .coin-modal-head {
  color: var(--tx);
}

:root[data-theme='light'] .coin-modal-badge {
  background: linear-gradient(135deg, rgba(201, 120, 82, .14), rgba(212, 160, 100, .10));
}

:root[data-theme='light'] .coin-wallet-panel {
  background: linear-gradient(135deg, rgba(255, 246, 236, .96), rgba(248, 238, 226, .98));
  border-color: rgba(201, 120, 82, .16);
}

:root[data-theme='light'] .coin-wallet-label {
  color: var(--tx2);
}

:root[data-theme='light'] .coin-wallet-toggle,
:root[data-theme='light'] .coin-wallet-amount,
:root[data-theme='light'] .coin-total span {
  color: var(--amber);
}

:root[data-theme='light'] .coin-wallet-sub {
  color: var(--tx3);
}

:root[data-theme='light'] .coin-wallet-recharge {
  background: rgba(255, 255, 255, .88);
  border-color: rgba(112, 101, 89, .14);
  color: var(--tx2);
}

:root[data-theme='light'] .coin-wallet-recharge:hover {
  background: rgba(245, 238, 230, .92);
  border-color: rgba(201, 120, 82, .24);
  color: var(--amber);
}

:root[data-theme='light'] .coin-target-card {
  background: rgba(255, 255, 255, .88);
  border-color: rgba(112, 101, 89, .10);
}

:root[data-theme='light'] .coin-target-name {
  color: var(--tx);
}

:root[data-theme='light'] .coin-target-sub {
  color: var(--tx2);
}

:root[data-theme='light'] .coin-target-icon {
  box-shadow: none;
}

:root[data-theme='light'] .coin-section-title {
  color: var(--tx2);
}

:root[data-theme='light'] .coin-tier {
  background: rgba(255, 255, 255, .88);
  border-color: rgba(112, 101, 89, .10);
}

:root[data-theme='light'] .coin-tier:hover {
  background: rgba(245, 238, 230, .92);
  border-color: rgba(201, 120, 82, .22);
}

:root[data-theme='light'] .coin-tier.on {
  background: linear-gradient(180deg, rgba(255, 243, 228, .98), rgba(249, 234, 218, .96));
  border-color: rgba(201, 120, 82, .42);
  box-shadow: inset 0 0 0 1px rgba(201, 120, 82, .10);
}

:root[data-theme='light'] .coin-tier-label {
  color: var(--tx2);
}

:root[data-theme='light'] .coin-tier.on .coin-tier-label {
  color: var(--amber);
}

:root[data-theme='light'] .coin-disc {
  filter: drop-shadow(0 4px 12px rgba(201, 120, 82, .18));
}

:root[data-theme='light'] .coin-more-box {
  background: rgba(255, 255, 255, .88);
  border-color: rgba(112, 101, 89, .10);
}

:root[data-theme='light'] .coin-more-input {
  background: rgba(255, 255, 255, .92);
  border-color: rgba(112, 101, 89, .14);
  color: var(--tx);
}

:root[data-theme='light'] .coin-more-input:focus {
  background: #fff;
  border-color: var(--amber);
}

:root[data-theme='light'] .coin-more-sparkle {
  color: var(--amber);
}

:root[data-theme='light'] .coin-message {
  background: rgba(255, 255, 255, .88);
  border-color: rgba(112, 101, 89, .12);
  color: var(--tx);
}

:root[data-theme='light'] .coin-message::placeholder {
  color: var(--tx3);
}

:root[data-theme='light'] .coin-message:focus {
  background: #fff;
  border-color: var(--amber);
}

:root[data-theme='light'] .coin-modal-foot {
  border-top-color: rgba(112, 101, 89, .10);
}

:root[data-theme='light'] .coin-total {
  color: var(--tx);
}

:root[data-theme='light'] .coin-foot-btn-ghost {
  background: rgba(255, 255, 255, .88);
  border-color: rgba(112, 101, 89, .14);
  color: var(--tx2);
}

:root[data-theme='light'] .coin-foot-btn-ghost:hover {
  background: rgba(245, 238, 230, .92);
  border-color: rgba(201, 120, 82, .24);
  color: var(--tx);
}

:root[data-theme='light'] .coin-foot-btn-primary {
  background: linear-gradient(180deg, #d08a4a, #c47a3e);
  color: #fff;
  box-shadow: 0 6px 18px rgba(201, 120, 82, .22);
}

:root[data-theme='light'] .coin-foot-btn-primary:hover {
  background: linear-gradient(180deg, #c47a3e, #b86e34);
}

:root[data-theme='light'] .coin-rain-drop {
  color: rgba(201, 120, 82, .7);
}
</style>
