<template>
  <section class="page intake">
    <header class="page-head">
      <div>
        <h2>报告来件登记</h2>
        <p class="page-desc">查验来件后，将证据补入原报告的复核队列；也可导出离线准备包，交同事补写完说明再导回原报告办理。</p>
      </div>
      <RouterLink to="/dossier">打开报告证据包</RouterLink>
    </header>
    <form @submit.prevent="validate()">
      <label>来件 JSON
        <textarea v-model="input" rows="8" cols="60" @input="onInput" />
      </label>
      <div class="intake-actions">
        <button type="button" class="btn" @click="example">填入来件示例</button>
        <button type="button" class="btn" data-testid="load-pack" @click="openPack">导入离线准备包</button>
        <button type="submit" class="btn primary">检查来件</button>
      </div>
      <input ref="filePicker" class="hidden-file" type="file" accept=".json,application/json" @change="importPack" />
    </form>
    <p role="status" data-testid="intake-status">{{ status }}</p>
    <section v-if="staged" aria-label="来件预览" data-testid="intake-preview">
      <h3>{{ staged.carrier }} · {{ staged.report }}<span v-if="prepNo"> · 准备号 {{ prepNo }}</span></h3>
      <article v-for="(item, index) in staged.items" :key="index" class="intake-item">
        <h4>{{ evidenceKinds[item.kind].label }} · 来源 {{ item.source }} · {{ item.audience === 'public' ? '拟公开' : '内部复核' }}</h4>
        <p v-if="item.approved" class="tag">已批准</p>
        <DossierContent :body="item.body" audience="review" />
        <template v-if="item.internalBody">
          <p class="tag">内阅步骤</p>
          <DossierContent :body="item.internalBody" audience="review" />
        </template>
      </article>
      <div class="intake-actions">
        <button type="button" class="btn primary" @click="register">登记本批来件</button>
        <button type="button" class="btn" data-testid="export-pack" @click="savePack">导出离线准备包</button>
      </div>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { listRows } from '@/data/local-store'
import DossierContent from './DossierContent.vue'
import { readIntake, type Intake } from '@/dossier/intake'
import { exportPack, prepNoFor, readPack } from '@/dossier/pack'
import { registerPrepared } from '@/dossier/prepare'
import { correctionsForPack, evidenceKinds, readDossier, saveDossier } from '@/dossier/records'

const DRAFT_KEY = 'risk-report-desk:intake-draft'

const input = ref('')
const staged = ref<Intake | null>(null)
const status = ref('')
const filePicker = ref<HTMLInputElement>()
const prepNo = computed(() => staged.value?.prepNo ?? (staged.value ? prepNoFor(staged.value.carrier) : ''))

// 检查结果与输入一起留在本机：离开页面再回来仍能看到上次检查的两项材料。
function persistDraft() {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ input: input.value, staged: staged.value, status: status.value }))
  } catch {
    // 存不下时不影响本页面的检查结果。
  }
}

function restoreDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return
    const value = JSON.parse(raw) as { input?: unknown; staged?: unknown; status?: unknown }
    if (typeof value.input === 'string') input.value = value.input
    if (typeof value.status === 'string') status.value = value.status
    if (value.staged) staged.value = readIntake(JSON.stringify(value.staged))
  } catch {
    // 草稿损坏时从空白开始。
  }
}

watch([input, staged, status], persistDraft, { deep: true })

function onInput() {
  staged.value = null
  status.value = ''
}

function example() {
  input.value = JSON.stringify({ report: 'REPO-0001', carrier: 'IN-0912', items: [
    { kind: 'indicator', source: 901, audience: 'public', body: '<p>复测备用率 <strong>76%</strong>。</p><ul><li>已核对现场读数</li></ul>' },
    { kind: 'review', source: 901, audience: 'review', body: '<p>复核员补记 <em>需复测</em>。</p>' },
  ] }, null, 2)
  staged.value = null
  status.value = ''
}

function validate(raw = input.value) {
  staged.value = null
  try {
    const intake = readIntake(raw)
    if (!listRows('report').some(row => row['报告编号'] === intake.report)) throw new Error('没有这份报告。')
    staged.value = intake
    status.value = `已检查 ${intake.items.length} 条来件。`
  } catch (error) {
    status.value = error instanceof Error ? error.message : '来件无法检查。'
  }
}

function savePack() {
  if (!staged.value) return
  const pack = exportPack(staged.value, prepNo.value)
  const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `离线准备包-${pack.prepNo}.json`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
  status.value = `${pack.prepNo} 的离线准备包已导出，共 ${pack.items.length} 条。`
}

function openPack() {
  filePicker.value?.click()
}

function importPack(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  ;(event.target as HTMLInputElement).value = ''
  if (!file) return
  void file.text().then(raw => {
    try {
      const pack = readPack(raw)
      validate(JSON.stringify({ ...pack, prepNo: pack.prepNo }))
      status.value = `已导入离线准备包 ${pack.prepNo}，共 ${pack.items.length} 条。`
    } catch (error) {
      staged.value = null
      status.value = error instanceof Error ? error.message : '离线准备包无法导入。'
    }
  })
}

function register() {
  const intake = staged.value
  if (!intake) return
  try {
    const pack = prepNo.value
    let dossier = readDossier(intake.report)
    dossier = registerPrepared(
      dossier,
      intake.items.map(item => ({
        kind: item.kind,
        source: item.source,
        body: item.body,
        audience: item.audience,
        prepNo: pack,
        carrier: intake.carrier,
        role: item.role,
        internalBody: item.internalBody,
        basisEdition: item.basisEdition,
        approved: item.approved,
      })),
      (kind, source) => listRows(kind).find(row => Number(row.id) === source && row['报告编号'] === intake.report),
    )
    dossier = correctionsForPack(dossier, pack)
    saveDossier(intake.report, dossier)
    staged.value = null
    status.value = `${intake.carrier} 的 ${intake.items.length} 条证据已按准备号 ${pack} 进入复核。`
  } catch (error) {
    status.value = error instanceof Error ? error.message : '来件登记失败。'
  }
}

onMounted(restoreDraft)
</script>

<style scoped>
.intake { display: grid; gap: .8rem; }
.intake label { display: flex; flex-direction: column; gap: .4rem; margin: .5rem 0; }
.intake textarea { width: min(42rem, 80vw); }
.intake-actions { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .6rem; }
.intake-item { border: 1px solid var(--border); border-radius: 8px; padding: .6rem .8rem; margin: .6rem 0; background: #fff; }
.tag { display: inline-block; font-size: 12px; color: var(--muted); border: 1px solid var(--border); border-radius: 999px; padding: 0 .5rem; margin: .2rem 0; }
.hidden-file { display: none; }
</style>
