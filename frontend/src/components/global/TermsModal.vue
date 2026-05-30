<!-- 中文：用户协议/隐私条款弹窗。 -->
<script setup lang="ts">
defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()
</script>

<template>
  <Transition name="fade">
    <div v-if="open" class="terms-overlay" @click.self="emit('close')">
      <div class="terms-modal">
        <button class="terms-close" @click="emit('close')" aria-label="关闭">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
        <div class="terms-header">
          <div class="terms-title">kapibala 使用条款与免责声明</div>
          <div class="terms-meta">最近更新：2026 年 5 月</div>
        </div>

        <div class="terms-body">
          <section>
            <h3>一、协议接受</h3>
            <p>本协议是您（下称"用户"）与 kapibala 社区（下称"本平台"）之间就账户注册、使用本平台所提供的内容、工具、模型、数据集、学习路径、交易等全部服务所订立的协议。
              用户一旦勾选"我已阅读并同意"或开始使用任何服务，即视为已充分阅读、理解并接受本协议全部条款。</p>
          </section>

          <section>
            <h3>二、账户注册与使用</h3>
            <ol>
              <li>用户须使用本人真实有效的手机号码完成注册，<b>同一手机号仅可注册一个账号</b>。</li>
              <li>用户名仅支持<b>中文、英文、数字、下划线</b>，长度 2-20 位，且全站<b>唯一</b>，注册后默认不可更改。</li>
              <li>密码应不少于 8 位，需同时包含字母与数字；妥善保管账号与密码是用户自身的责任。</li>
              <li>禁止使用违反法律法规、公序良俗、侵犯他人合法权益的用户名或资料。</li>
              <li>账号属个人使用凭证，不得出借、出租、出售或以任何方式与他人共享；因账号泄漏导致的损失由用户自行承担。</li>
            </ol>
          </section>

          <section>
            <h3>三、用户内容与知识产权</h3>
            <ol>
              <li>用户在本平台发布的笔记、帖子、模型、数据集、技能、MCP、视频、Idea 等内容（统称"用户内容"），其知识产权归用户本人或合法权利人所有。</li>
              <li>用户授予本平台一项<b>全球范围、免费、可转授权</b>的使用许可，用于内容的存储、传输、展示、推荐与必要的安全合规处理。</li>
              <li>用户须保证其上传或分享的内容合法、原创或已取得合法授权，不侵犯任何第三方的知识产权、人格权、商业秘密等权益。</li>
              <li>本平台有权对违法、违规、低质或被多次投诉的内容进行隐藏、下架、删除或注销账号处理，无需事先通知。</li>
            </ol>
          </section>

          <section>
            <h3>四、AI 服务与生成内容</h3>
            <ol>
              <li>本平台聚合并提供来自第三方厂商的大模型与 AI 工具能力，输出内容可能存在偏差、错误或不准确之处，<b>仅供学习与参考</b>。</li>
              <li>用户不应将 AI 生成内容直接用于医疗、法律、金融等关键决策，因依赖此类内容造成的任何后果由用户自行承担。</li>
              <li>用户应自行确保其输入与生成内容的合法性与合规性，禁止用于任何违反法律法规或本协议的用途。</li>
            </ol>
          </section>

          <section>
            <h3>五、付费、交易与结算</h3>
            <ol>
              <li>本平台中的付费内容、服务订单、专栏订阅、模型 API 调用等均以下单页面的实时价格为准。</li>
              <li>充值、佣金、结算与提现遵循《钱包与结算规则》。涉及实名认证、银行卡绑定等操作时，用户应提供真实合法的信息。</li>
              <li>因网络、第三方支付、银行系统等不可抗力或非平台原因导致的交易延迟、失败，由相关第三方负责处理，本平台尽力协助。</li>
            </ol>
          </section>

          <section>
            <h3>六、隐私保护</h3>
            <p>本平台仅在为您提供服务所必需的范围内收集与使用您的个人信息（如手机号、设备指纹、登录日志等），
              并按法律法规要求的合理安全等级予以保护。我们不会向任何第三方出售您的个人信息。详见《隐私政策》。</p>
          </section>

          <section>
            <h3>七、非活跃账号处理</h3>
            <p>若账号连续 <b>12 个月</b>未登录，本平台有权将其标记为非活跃账号；连续 <b>24 个月</b>未登录或经合理通知无法联系的账号，本平台可以注销或回收。被回收账号下的非交易性数据可能被永久删除，请知悉。</p>
          </section>

          <section>
            <h3>八、免责声明</h3>
            <ol>
              <li>本平台按"现状"提供服务，不对服务的及时性、连续性、无错误、绝对安全做出任何明示或默示的担保。</li>
              <li>因网络环境、电信运营商、第三方接口、不可抗力等导致的服务中断或数据丢失，本平台不承担赔偿责任。</li>
              <li>用户因使用本平台、依赖平台内任何信息（含 AI 输出、第三方内容、用户内容）所产生的任何直接或间接损失，由用户自行承担。</li>
              <li>本平台仅作为信息与工具的提供方与撮合方，不对用户之间、用户与第三方之间的纠纷承担连带责任。</li>
            </ol>
          </section>

          <section>
            <h3>九、协议变更与争议解决</h3>
            <p>本平台有权根据法律法规与业务需要对本协议进行修订，修订后将在显著位置公示，自公示之日起生效。
              如您继续使用本平台服务，即视为接受变更后的协议。本协议的签订、履行、解释与争议解决均适用中华人民共和国法律。
              如发生争议，双方应友好协商解决；协商不成的，任何一方均可向本平台运营方所在地有管辖权的人民法院提起诉讼。</p>
          </section>
        </div>

        <div class="terms-footer">
          <button class="btn-terms-close" @click="emit('close')">我已阅读</button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.terms-overlay {
  position: fixed; inset: 0; z-index: 10001;
  background: rgba(0,0,0,0.72);
  display: flex; align-items: center; justify-content: center;
  backdrop-filter: blur(4px);
}
.terms-modal {
  background: var(--bg);
  color: var(--tx);
  width: 640px; max-width: 92vw;
  max-height: 86vh;
  border-radius: 14px;
  display: flex; flex-direction: column;
  box-shadow: 0 24px 60px rgba(0,0,0,0.55);
  overflow: hidden;
  position: relative;
}
.terms-close {
  position: absolute; top: 12px; right: 12px;
  width: 30px; height: 30px; border-radius: 50%;
  background: var(--s2); border: none; cursor: pointer;
  color: var(--tx2);
  display: flex; align-items: center; justify-content: center;
  z-index: 2;
}
.terms-close:hover { background: var(--s3); color: var(--tx); }
.terms-header {
  padding: 20px 28px 14px;
  border-bottom: .5px solid var(--bd);
}
.terms-title { font-size: 17px; font-weight: 600; color: var(--tx); }
.terms-meta { font-size: 11px; color: var(--tx3); margin-top: 4px; }

.terms-body {
  padding: 20px 28px;
  overflow-y: auto;
  flex: 1;
  font-size: 13px;
  line-height: 1.78;
  color: var(--tx2);
}
.terms-body section { margin-bottom: 18px; }
.terms-body h3 {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--tx);
  margin: 0 0 6px;
}
.terms-body p { margin: 4px 0; }
.terms-body ol { padding-left: 20px; margin: 6px 0; }
.terms-body ol li { margin: 3px 0; }
.terms-body b { color: var(--tx); font-weight: 600; }

.terms-footer {
  padding: 12px 28px 18px;
  border-top: .5px solid var(--bd);
  display: flex; justify-content: flex-end;
}
.btn-terms-close {
  background: var(--amber);
  color: #1a0e00;
  border: none;
  font-size: 13px;
  font-weight: 500;
  padding: 8px 24px;
  border-radius: 8px;
  cursor: pointer;
}
.btn-terms-close:hover { filter: brightness(1.08); }

.fade-enter-active, .fade-leave-active { transition: opacity .2s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
