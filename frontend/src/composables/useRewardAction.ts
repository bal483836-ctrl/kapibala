import { ref } from 'vue'
import { WalletApi } from '@/api/endpoints'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import type { RewardTargetType } from '@/types'

interface RewardWalletSnapshot {
  points: number
  cash: number
  frozen: number
}

interface UseRewardActionOptions {
  targetType: RewardTargetType
  targetId: string
  points?: number
  amount?: number
  message?: string
  actionLabel?: string
  successLabel?: string
  onApplied?: (result: { wallet: RewardWalletSnapshot; refUrl?: string }) => void
}

// 中文摘要：投币/打赏组合函数。封装登录校验、防重复、调用钱包接口与 Toast 反馈。
export function useRewardAction() {
  const ui = useUiStore()
  const auth = useAuthStore()
  const rewarding = ref(false)
  const rewarded = ref(false)

  function resetRewardState() {
    rewarding.value = false
    rewarded.value = false
  }

  async function submitReward(options: UseRewardActionOptions) {
    if (rewarding.value) return false
    if (!auth.isLoggedIn) {
      ui.openLogin()
      return false
    }
    if (rewarded.value) {
      ui.toast(`本次访问中已完成${options.actionLabel || '投币'}，可在钱包流水中查看记录`, 'info')
      return false
    }

    try {
      rewarding.value = true
      const result = await WalletApi.reward({
        targetType: options.targetType,
        targetId: options.targetId,
        points: options.points ?? 1,
        amount: options.amount ?? 0,
        message: options.message,
      })
      rewarded.value = true
      options.onApplied?.({ wallet: result.wallet, refUrl: result.refUrl })
      const balanceParts: string[] = []
      if ((options.points ?? 1) > 0) balanceParts.push(`${result.wallet.points} 枚币`)
      if ((options.amount ?? 0) > 0) balanceParts.push(`¥${Number(result.wallet.cash || 0).toFixed(2)}`)
      ui.toast(`${options.successLabel || '投币成功'}，当前余额 ${balanceParts.join(' / ') || '已同步'}`, 'success')
      return true
    } catch (error: any) {
      ui.toast(error?.message || `${options.actionLabel || '投币'}失败，请稍后重试`, 'warning')
      return false
    } finally {
      rewarding.value = false
    }
  }

  return {
    rewarding,
    rewarded,
    resetRewardState,
    submitReward,
  }
}
