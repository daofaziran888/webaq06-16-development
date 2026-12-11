<template>
  <section class="page dossier">
    <header class="page-head">
      <div>
        <h2>报告证据包</h2>
        <p class="page-desc">从报告相关记录摘录证据，复核后签发公开副本；来件按准备号补充说明后仍在原报告办理。</p>
      </div>
      <RouterLink to="/dossier/intake">报告来件登记</RouterLink>
    </header>
    <label class="filter-item">报告编号
      <select v-model="report" data-testid="dossier-report">
        <option v-for="row in reports" :key="row.id" :value="String(row['报告编号'])">{{ row['报告编号'] }} · {{ row['报告标题'] }}</option>
      </select>
    </label>
    <form v-if="report" class="evidence-form" @submit.prevent="addSection">
      <h3>选取业务记录</h3>
      <label>证据类型 <select v-model="kind"><option v-for="(item, name) in evidenceKinds" :key="name" :value="name">{{ item.label }}</option></select></label>
      <label>来源条目 <select v-model="source" required>
        <option value="">选择同报告条目</option>
        <option v-for="row in availableRows" :key="row.id" :value="String(row.id)">{{ row[evidenceKinds[kind].title] }} · {{ row[evidenceKinds[kind].detail] }}</option>
      </select></label>
      <label>使用范围 <select v-model="audience"><option value="review">内部复核</option><option value="public">公开副本</option></select></label>
      <label>证据说明 <textarea v-model="body" placeholder="支持段落和重点标记" required></textarea></label>
      <button class="btn primary" type="submit">加入复核材料</button>
    </form>
    <p role="status" data-testid="dossier-status">{{ message }}</p>

    <section aria-label="复核材料">
      <h3>复核材料</h3>
      <p v-if="!dossier.sectionList.length">本报告还没有复核材料。</p>
      <article v-for="item in dossier.sectionList" :key="item.id" class="evidence-card" :data-section="item.id" :data-prep="item.prepNo ?? ''">
        <h4>{{ evidenceKinds[item.kind].label }} · {{ item.title }}</h4>
        <p class="meta">
          {{ item.audience === 'public' ? '公开副本' : '内部复核' }} · {{ decisions[item.decision] }}
          <template v-if="item.prepNo"> · 准备号 {{ item.prepNo }}</template>
          <template v-if="item.carrier"> · 来件 {{ item.carrier }}</template>
          <template v-if="item.handedBack"> · 已交回</template>
        </p>
        <!-- 复核入口：保留补写材料的重点与内阅步骤 -->
        <DossierContent :body="item.body" audience="review" />
        <template v-if="item.internalBody">
          <p class="tag">内阅步骤</p>
          <DossierContent :body="item.internalBody" audience="review" />
        </template>
        <p v-if="pendingFor(item)" class="tag pending" data-testid="pending-receipt">实收处理中，回执尚未返回</p>
        <div class="row-actions">
          <button class="btn" type="button" @click="decide(item.id, 'accepted')">确认材料</button>
          <button class="btn" type="button" @click="decide(item.id, 'returned')">退回材料</button>
          <button v-if="item.prepNo" class="btn" type="button" @click="openSupplement(item.id)">补写说明</button>
        </div>
        <template v-if="supplementFor === item.id">
          <label class="supplement">补充说明 <textarea v-model="supplementBody" rows="4" /></label>
          <div class="row-actions">
            <button class="btn primary" type="button" data-testid="save-supplement" @click="saveSupplement(item.id)">保存补充说明</button>
            <button class="btn" type="button" @click="supplementFor = null">取消</button>
          </div>
        </template>
      </article>
    </section>

    <section aria-label="更正事项" v-if="dossier.corrections.length">
      <h3>更正事项</h3>
      <article v-for="item in dossier.corrections" :key="item.id" class="evidence-card" :data-correction="item.id">
        <h4>更正 · 准备号 {{ item.prepNo }}</h4>
        <p>{{ item.description }}</p>
        <p class="meta">
          承接未决项：来源 {{ pendingOf(item)?.source ?? '—' }} ·
          {{ item.status === 'open' ? '待实收' : item.status === 'received' ? '已实收' : '已留用回执' }}
          <template v-if="item.receiptNo"> · 回执 {{ item.receiptNo }}</template>
          <template v-if="item.basisEdition"> · 依据第 {{ item.basisEdition }} 版</template>
        </p>
        <div class="row-actions">
          <button class="btn primary" type="button" data-testid="correct-receive" @click="receive('correction', item.pendingSectionId, item.id)">从更正事项实收</button>
        </div>
        <p class="tag">办理依据：{{ basisLabel(item) }}</p>
      </article>
    </section>

    <section aria-label="实收回执">
      <h3>实收回执</h3>
      <p v-if="!dossier.receipts.length">本报告还没有实收回执。</p>
      <article v-for="item in dossier.receipts" :key="item.no" class="evidence-card" :data-receipt="item.no">
        <h4>{{ item.no }} · 准备号 {{ item.prepNo }}</h4>
        <p class="meta">凭据归属：{{ item.heldBy === 'original' ? '原待办留存' : '更正事项持有' }} · {{ item.at }}</p>
      </article>
      <article v-for="item in dossier.pendingReceipts" :key="item.token" class="evidence-card pending" data-testid="pending-receipt-card">
        <h4>回执待返回 · 准备号 {{ item.prepNo }}</h4>
        <p class="meta">{{ item.mode === 'correction' ? '更正事项实收' : '原待办收妥' }} · 期间两侧都不能再取得新的实收资格</p>
        <button class="btn" type="button" data-testid="complete-receipt" @click="complete(item.token)">登记回执返回</button>
      </article>
    </section>

    <section aria-label="原待办办理">
      <h3>原待办办理</h3>
      <div class="prep-bar">
        <label class="filter-item">准备号 <input v-model="prepFilter" data-testid="prep-filter" placeholder="按准备号办理" /></label>
        <button class="btn" type="button" data-testid="hand-back-pack" @click="handBack">交回原准备包</button>
      </div>
      <p v-if="!packPending.length">没有待办理的来件。</p>
      <article v-for="item in packPending" :key="item.id" class="evidence-card" :data-pending="item.id">
        <h4>{{ evidenceKinds[item.kind].label }} · 来源 {{ item.source }} · 准备号 {{ item.prepNo }}</h4>
        <p class="meta">{{ decisions[item.decision] }}<template v-if="item.handedBack"> · 已交回，只掌握办理依据</template></p>
        <div class="row-actions">
          <button class="btn primary" type="button" data-testid="receive-original" @click="receive('original', item.id)">在原待办收妥</button>
          <button class="btn" type="button" data-testid="submit-original" @click="submit(item.id)">提交同一说明</button>
        </div>
        <p v-if="item.receiptNo" class="tag" data-testid="basis-receipt">原单留存回执：{{ item.receiptNo }}</p>
        <p v-else-if="item.basisReceiptNo" class="tag" data-testid="basis-receipt">可找回凭据：{{ item.basisReceiptNo }}</p>
      </article>
    </section>

    <section aria-label="公开预览">
      <h3>公开预览</h3>
      <p v-if="!publicSections.length">暂无可签发的公开证据。</p>
      <article v-for="item in publicSections" :key="item.id" class="evidence-card">
        <h4>{{ item.title }}</h4>
        <DossierContent :body="item.body" audience="public" />
      </article>
      <button class="btn primary" type="button" :disabled="!publicSections.length" @click="issue">签发公开副本</button>
    </section>

    <section aria-label="签发记录">
      <h3>签发记录</h3>
      <p v-if="!dossier.editions.length">本报告尚未签发。</p>
      <article v-for="edition in dossier.editions" :key="edition.number" class="evidence-card" :data-edition="edition.number">
        <h4>第 {{ edition.number }} 版 · {{ edition.state === 'issued' ? '已签发' : '已归档' }}</h4>
        <p>含 {{ edition.sections.length }} 条证据</p>
        <p v-if="edition.approvedFor?.length" class="tag">已核准为依据：{{ edition.approvedFor.join('、') }}</p>
        <div class="row-actions">
          <button class="btn" type="button" @click="download(edition)">下载公开副本</button>
          <button v-if="edition.state === 'issued'" class="btn" type="button" @click="archive(edition.number)">归档此版本</button>
          <button class="btn" type="button" data-testid="approve-edition" @click="approve(edition.number)">核准为更正依据</button>
          <input v-model="approvalPrepNo" class="approval-input" data-testid="approval-prep" placeholder="更正准备号" />
        </div>
      </article>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { listRows } from '@/data/local-store'
import DossierContent from './DossierContent.vue'
import { publicEditionDocument } from '@/dossier/edition'
import type { Correction, Edition, EvidenceKind, Section } from '@/dossier/records'
import {
  approveEditionFor,
  archiveEdition,
  completeReceipt,
  eligibleSections,
  handBackPack,
  evidenceKinds,
  issueEdition,
  pendingReceiptFor,
  readDossier,
  saveDossier,
  startReceipt,
  submitFromOriginal,
  supplementSection,
  addEvidence,
} from '@/dossier/records'

const reports = listRows('report')
const report = ref(String(reports[0]?.['报告编号'] ?? ''))
const kind = ref<EvidenceKind>('indicator')
const source = ref('')
const body = ref('')
const audience = ref<Section['audience']>('review')
const dossier = ref(readDossier(report.value))
const message = ref('')
const supplementFor = ref<string | null>(null)
const supplementBody = ref('')
const approvalPrepNo = ref('')
const decisions = { pending: '待复核', accepted: '已确认', returned: '已退回' }
const availableRows = computed(() => listRows(kind.value).filter(row => String(row['报告编号'] ?? '') === report.value))
const publicSections = computed(() => eligibleSections(dossier.value))
const prepFilter = ref('')
// 原待办列表覆盖尚未收妥、以及已收妥/已交回但仍需原窗口提交同一说明的条目。
const packPending = computed(() => dossier.value.sectionList.filter(section =>
  section.prepNo &&
  section.role !== 'correction' &&
  (!prepFilter.value.trim() || section.prepNo === prepFilter.value.trim())))

watch(kind, () => { source.value = '' })
watch(report, value => {
  dossier.value = readDossier(value)
  source.value = ''
  body.value = ''
  message.value = ''
  supplementFor.value = null
})

function persist(next: typeof dossier.value, status: string) {
  saveDossier(report.value, next)
  dossier.value = next
  message.value = status
}

function pendingFor(section: Section) {
  return pendingReceiptFor(dossier.value, section)
}

function pendingOf(correction: Correction) {
  return dossier.value.sectionList.find(section => section.id === correction.pendingSectionId)
}

function basisLabel(correction: Correction) {
  const edition = correction.basisEdition
    ? dossier.value.editions.find(item => item.number === correction.basisEdition)
    : undefined
  if (!edition) return '尚未核准签发版'
  return `第 ${edition.number} 版（按版次核准，不按同名指标）`
}

function addSection() {
  const row = availableRows.value.find(item => String(item.id) === source.value)
  if (!row) return
  try {
    persist(addEvidence(dossier.value, kind.value, row, body.value, audience.value), '材料已加入复核。')
    body.value = ''
  } catch (error) {
    message.value = error instanceof Error ? error.message : '材料未保存。'
  }
}

function decide(id: string, decision: Section['decision']) {
  const sectionList = dossier.value.sectionList.map(section => section.id === id ? { ...section, decision } : section)
  persist({ ...dossier.value, sectionList }, decisions[decision])
}

function openSupplement(id: string) {
  const section = dossier.value.sectionList.find(item => item.id === id)
  supplementFor.value = id
  supplementBody.value = section?.body ?? ''
}

function saveSupplement(id: string) {
  try {
    persist(supplementSection(dossier.value, id, supplementBody.value), '补充说明已保存，仍在原报告复核。')
    supplementFor.value = null
  } catch (error) {
    message.value = error instanceof Error ? error.message : '补充说明未保存。'
  }
}

/** 两种收妥方式共用：先占住唯一实收资格，回执返回后再落凭据。 */
function receive(mode: 'original' | 'correction', pendingSectionId: string, correctionId?: string) {
  try {
    persist(startReceipt(dossier.value, { pendingSectionId, correctionId, mode }), '已登记实收，等待回执返回。')
  } catch (error) {
    message.value = error instanceof Error ? error.message : '实收未登记。'
  }
}

function complete(token: string) {
  try {
    const result = completeReceipt(dossier.value, token)
    persist(result.dossier, `回执 ${result.receipt.no} 已返回。`)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '回执未登记。'
  }
}

function handBack() {
  const prepNo = prepFilter.value.trim()
  if (!prepNo) { message.value = '请先填写要交回的准备号。'; return }
  try {
    persist(handBackPack(dossier.value, prepNo), `${prepNo} 的原准备包已交回，同名处置未一并带入。`)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '准备包未交回。'
  }
}

function submit(sectionId: string) {
  try {
    const result = submitFromOriginal(dossier.value, sectionId)
    persist(result.dossier, result.pending
      ? '已提交同一说明，回执仍未返回。'
      : `已提交同一说明，凭据 ${result.receipt?.no}。`)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '提交未完成。'
  }
}

function approve(number: number) {
  const prepNo = approvalPrepNo.value.trim()
  if (!prepNo) { message.value = '请先填写这次更正对应的准备号。'; return }
  try {
    persist(approveEditionFor(dossier.value, number, prepNo), `第 ${number} 版已核准为 ${prepNo} 的依据。`)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '核准未完成。'
  }
}

function issue() {
  try {
    const next = issueEdition(dossier.value)
    persist(next, `第 ${next.sequence} 版已签发。`)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '签发未完成。'
  }
}

function archive(number: number) {
  persist(archiveEdition(dossier.value, number), `第 ${number} 版已归档。`)
}

function download(edition: Edition) {
  const blob = new Blob([publicEditionDocument(report.value, edition)], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `公开证据包-第${edition.number}版.html`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
</script>

<style scoped>
.dossier { display: grid; gap: 1rem; }
.evidence-form { display: grid; gap: .6rem; justify-items: start; }
.evidence-form label { display: flex; gap: .6rem; align-items: start; }
.evidence-form textarea { width: min(38rem, 65vw); min-height: 5rem; }
.evidence-card { border: 1px solid var(--border); padding: .8rem; margin: .5rem 0; background: #fff; border-radius: 8px; }
.evidence-card .btn { margin-right: .4rem; }
.meta { color: var(--muted); font-size: 12px; }
.tag { display: inline-block; font-size: 12px; border: 1px solid var(--border); border-radius: 999px; padding: 0 .5rem; margin: .2rem 0; color: var(--muted); }
.tag.pending { color: #b42318; border-color: #f0b4ae; }
.supplement { display: block; margin-top: .5rem; }
.supplement textarea { width: min(38rem, 70vw); }
.row-actions { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .4rem; align-items: center; }
.prep-bar { display: flex; gap: .6rem; align-items: flex-end; margin-bottom: .5rem; }
.approval-input { width: 10rem; padding: .3rem .5rem; border: 1px solid var(--border); border-radius: 6px; }
</style>
