<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import rawCountries from '../assets/countries-main/countries.json'
import { useI18n } from '../composables/useI18n'

const { t, lang, supported, setLanguage } = useI18n()

/* [NEW] Métadonnées de langue : label affiché + code flag-icons */
const LANG_META = {

  en: { label: 'US', flag: 'us' },
  es: { label: 'ES', flag: 'es' },
  fi: { label: 'FI', flag: 'fi' },
  fr: { label: 'FR', flag: 'fr' },
  mg: { label: 'MG', flag: 'mg' },
  sv: { label: 'SV', flag: 'se' },
}

function langFlag(code) {
  return LANG_META[code]?.flag || code
}

function langLabel(code) {
  return LANG_META[code]?.label || String(code).toUpperCase()
}

const langDropdownOpen = ref(false)
const langFieldRef = ref(null)

function toggleLangDropdown() {
  langDropdownOpen.value = !langDropdownOpen.value
}

function selectLanguage(code) {
  setLanguage(code)
  langDropdownOpen.value = false
}

/* ===================== Normalisation du JSON pays ===================== */
function normalizeCountry(c) {
  const dialRaw = String(c.phone_code || '').trim()
  const dial = dialRaw.startsWith('+') ? dialRaw : dialRaw ? `+${dialRaw}` : ''
  const format = String(c.phone_format || '').trim()
  const groups = format
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((block) => block.replace(/[^#0-9]/g, '').length)
    .filter((n) => n > 0)
  const localLength = groups.reduce((s, n) => s + n, 0) || 0
  const iso2 = (c.iso2 || '').toUpperCase()
  const flag =
    c.flag_emoji ||
    (iso2.length === 2
      ? iso2.replace(/./g, (ch) => String.fromCodePoint(127397 + ch.charCodeAt(0)))
      : '')
  return {
    iso2,
    iso3: c.iso3 || '',
    dial,
    localLength,
    groups: groups.length ? groups : localLength ? [localLength] : [],
    placeholder: format.replace(/[#0]/g, '0') || '0'.repeat(localLength || 0),
    name: c.name || iso2,
    flag,
  }
}

const countries = (Array.isArray(rawCountries) ? rawCountries : rawCountries.countries || [])
  .map(normalizeCountry)
  .filter((c) => c.iso2 && c.dial && c.dial !== '+' && c.localLength > 0)
  .sort((a, b) => a.name.localeCompare(b.name))

const defaultCountry = countries.find((c) => c.iso2 === 'MG') || countries[0]

/* ===================== État ===================== */
const api = import.meta.env.VITE_API_URL || ''
const step = ref(1)
const publication = ref({ active: true, message: '' })
const profile = ref({ nom: '', prenoms: '', telephone: '' })
const user = ref(null)
const texte = ref('')
const rowVersion = ref(null)
const photos = ref([])
const notice = ref('')
const toast = ref(null)
const uploading = ref({})
const cooldownSeconds = ref(0)
const sessionReady = ref(false)
const submittingProfile = ref(false)
const returningToRegistration = ref(false)
const recoveryMode = ref(false)
const recoveryStep = ref(1)
const recoveryPhone = ref('')
const recoveryCode = ref('')
const recoverySubmitting = ref(false)
const recoveryCooldownSeconds = ref(0)
const maxPhotos = 4

const countryCode = ref(defaultCountry?.iso2 || '')
const localPhone = ref('')
const localPhoneFocused = ref(false)
const dropdownOpen = ref(false)
const phoneFieldRef = ref(null)
const phoneInputRef = ref(null)

const selectedCountry = computed(
  () => countries.find((c) => c.iso2 === countryCode.value) || defaultCountry,
)

/* ===================== Helpers téléphone ===================== */
function formatLocal(digits, groups) {
  if (!digits) return ''
  const parts = []
  let i = 0
  for (const size of groups) {
    if (i >= digits.length) break
    parts.push(digits.slice(i, i + size))
    i += size
  }
  if (i < digits.length) parts.push(digits.slice(i))
  return parts.join(' ')
}

function updateProfilePhone() {
  const digits = localPhone.value.replace(/\D/g, '')
  if (!digits) {
    profile.value.telephone = ''
    return
  }
  profile.value.telephone =
    `${selectedCountry.value.dial} ${formatLocal(digits, selectedCountry.value.groups)}`
}

const localPhoneInput = computed({
  get: () => {
    if (localPhoneFocused.value) return localPhone.value
    return formatLocal(localPhone.value, selectedCountry.value.groups)
  },
  set: (value) => {
    let digits = String(value || '').replace(/\D/g, '')
    digits = digits.replace(/^0+/, '')
    localPhone.value = digits.slice(0, selectedCountry.value.localLength)
    updateProfilePhone()
  },
})

function onPhoneFocus() {
  localPhoneFocused.value = true
  dropdownOpen.value = false
}

function onPhoneBlur() {
  localPhoneFocused.value = false
}

function toggleDropdown() {
  if (user.value) return
  dropdownOpen.value = !dropdownOpen.value
  nextTick(() => {
    if (!dropdownOpen.value && phoneInputRef.value) phoneInputRef.value.focus()
  })
}

function selectCountry(c) {
  countryCode.value = c.iso2
  localPhone.value = localPhone.value.slice(0, c.localLength)
  dropdownOpen.value = false
  updateProfilePhone()
}

function handleOutsideClick(event) {
  if (phoneFieldRef.value && !phoneFieldRef.value.contains(event.target)) {
    dropdownOpen.value = false
  }
  // [NEW]
  if (langFieldRef.value && !langFieldRef.value.contains(event.target)) {
    langDropdownOpen.value = false
  }
}

function parsePhone(fullPhone) {
  if (!fullPhone) {
    localPhone.value = ''
    return
  }
  const digits = String(fullPhone).replace(/\D/g, '')
  const sorted = [...countries].sort(
    (a, b) => b.dial.replace(/\D/g, '').length - a.dial.replace(/\D/g, '').length,
  )
  for (const c of sorted) {
    const dialDigits = c.dial.replace(/\D/g, '')
    if (digits.startsWith(dialDigits) && digits.length > dialDigits.length) {
      countryCode.value = c.iso2
      localPhone.value = digits.slice(dialDigits.length, dialDigits.length + c.localLength)
      return
    }
  }
  countryCode.value = defaultCountry?.iso2 || ''
  localPhone.value = digits.slice(0, defaultCountry?.localLength || 9)
}

/* ===================== Computeds UI ===================== */
const remaining = computed(() => 5000 - texte.value.length)
const currentStep = computed(() => Math.min(step.value, 3))
const orderedPhotos = computed(() => [...photos.value].sort((a, b) => a.order - b.order))
const photoSlots = computed(() =>
  Array.from({ length: maxPhotos }, (_, index) => {
    const order = index + 1
    return { order, photo: orderedPhotos.value[index] || null }
  }),
)
const formattedCooldown = computed(() => {
  const minutes = String(Math.floor(cooldownSeconds.value / 60)).padStart(2, '0')
  const seconds = String(cooldownSeconds.value % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
})
const formattedRecoveryCooldown = computed(() => {
  const minutes = String(Math.floor(recoveryCooldownSeconds.value / 60)).padStart(2, '0')
  const seconds = String(recoveryCooldownSeconds.value % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
})

let cooldownTimer
let recoveryCooldownTimer
let toastTimer
const recoveryCooldownStorageKey = 'qrcollect_recovery_cooldown'

/* ===================== API / toast ===================== */
function apiErrorMessage(detail, fallback = 'Une erreur est survenue.') {
  if (typeof detail === 'string' && detail.trim()) return detail
  if (Array.isArray(detail)) {
    return (
      detail
        .map((item) => {
          if (typeof item === 'string') return item
          if (!item || typeof item !== 'object') return ''
          const location = Array.isArray(item.loc)
            ? item.loc.filter((part) => part !== 'body' && part !== 'query').join('.')
            : ''
          const message = item.msg || item.message
          if (message === 'Field required') return `Le champ ${location || 'demandé'} est obligatoire.`
          if (message) return location ? `${location} : ${message}` : message
          return location ? `Erreur sur le champ ${location}.` : ''
        })
        .filter(Boolean)
        .join(' ') || fallback
    )
  }
  if (detail && typeof detail === 'object') {
    if (typeof detail.message === 'string') return detail.message
    if (typeof detail.msg === 'string') return detail.msg
  }
  return fallback
}

function showToast(message, type = 'info') {
  toast.value = { message, type }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = null }, 6000)
}

function dismissToast() {
  toast.value = null
  if (toastTimer) clearTimeout(toastTimer)
}

function setRecoveryCooldown(seconds, phone = recoveryPhone.value, persist = true) {
  if (recoveryCooldownTimer) clearInterval(recoveryCooldownTimer)
  recoveryCooldownSeconds.value = Math.max(0, Math.ceil(Number(seconds) || 0))
  recoveryPhone.value = phone
  recoveryMode.value = false
  recoveryStep.value = 1
  recoveryCode.value = ''
  if (recoveryCooldownSeconds.value <= 0) return
  if (persist) {
    try {
      localStorage.setItem(
        recoveryCooldownStorageKey,
        JSON.stringify({ phone, expiresAt: Date.now() + recoveryCooldownSeconds.value * 1000 }),
      )
    } catch (error) {
      console.error('Impossible de mémoriser le délai de récupération.', error)
    }
  }
  recoveryCooldownTimer = setInterval(() => {
    recoveryCooldownSeconds.value = Math.max(0, recoveryCooldownSeconds.value - 1)
    if (recoveryCooldownSeconds.value === 0) {
      clearInterval(recoveryCooldownTimer)
      recoveryCooldownTimer = null
      try { localStorage.removeItem(recoveryCooldownStorageKey) } catch (error) { console.error(error) }
    }
  }, 1000)
}

function restoreRecoveryCooldown() {
  try {
    const stored = JSON.parse(localStorage.getItem(recoveryCooldownStorageKey) || 'null')
    if (!stored || !Number.isFinite(stored.expiresAt)) return
    const seconds = Math.ceil((stored.expiresAt - Date.now()) / 1000)
    if (seconds > 0) setRecoveryCooldown(seconds, stored.phone || '', false)
    else localStorage.removeItem(recoveryCooldownStorageKey)
  } catch (error) {
    localStorage.removeItem(recoveryCooldownStorageKey)
    console.error(error)
  }
}

async function request(path, options = {}) {
  const response = await fetch(`${api}${path}`, { credentials: 'include', ...options })
  let data = {}
  try { data = await response.json() } catch (_) { }
  if (!response.ok) {
    const error = new Error(apiErrorMessage(data.detail))
    error.retryAfter = Number(
      response.headers.get('Retry-After') || data.detail?.retry_after_seconds || 0,
    )
    error.status = response.status
    error.code = data.detail?.code
    throw error
  }
  return data
}

async function loadStatus() {
  try { publication.value = await request('/api/publication/status') }
  catch (error) { notice.value = error.message }
}

function setCooldown(seconds) {
  if (cooldownTimer) clearInterval(cooldownTimer)
  cooldownSeconds.value = Math.max(0, Math.ceil(Number(seconds) || 0))
  if (cooldownSeconds.value > 0) {
    cooldownTimer = setInterval(() => {
      cooldownSeconds.value = Math.max(0, cooldownSeconds.value - 1)
      if (cooldownSeconds.value === 0) clearInterval(cooldownTimer)
    }, 1000)
  }
}

async function loadRegistrationSession() {
  try {
    const state = await request('/api/registration/session')
    setCooldown(state.remainingSeconds)
  } catch (error) {
    notice.value = error.message
  } finally {
    sessionReady.value = true
  }
}

function resetRegistration() {
  profile.value = { nom: '', prenoms: '', telephone: '' }
  countryCode.value = defaultCountry?.iso2 || ''
  localPhone.value = ''
  localPhoneFocused.value = false
  dropdownOpen.value = false
  user.value = null
  texte.value = ''
  rowVersion.value = null
  photos.value = []
  uploading.value = {}
  notice.value = ''
}

function applyProfile(data) {
  if (!data || !data.content) {
    throw new Error(
      'Le serveur n’a pas renvoyé le contenu du compte. Redémarrez l’API QR COLLECT, puis rechargez la page.',
    )
  }
  user.value = data
  profile.value = { nom: data.nom, prenoms: data.prenoms, telephone: data.telephone }
  parsePhone(data.telephone)
  texte.value = data.content.texte
  rowVersion.value = data.content.rowVersion
  photos.value = data.content.photos
  step.value = 2
}

async function loadAccountSession() {
  try { applyProfile(await request('/api/account/session')) }
  catch (error) { if (error.status !== 401) showToast(error.message, 'error') }
}

function startRecovery() {
  if (recoveryCooldownSeconds.value > 0) return
  notice.value = ''
  dismissToast()
  recoveryPhone.value = ''
  recoveryCode.value = ''
  recoveryStep.value = 1
  recoveryMode.value = true
}

function backToRegistration() {
  recoveryMode.value = false
  recoveryStep.value = 1
  recoveryPhone.value = ''
  recoveryCode.value = ''
  notice.value = ''
}

async function continueRecovery() {
  const phone = recoveryPhone.value.replace(/\D/g, '')
  if (phone.length < 6 || phone.length > 20) {
    showToast(t('toast.invalid_phone'), 'error')
    return
  }
  recoveryPhone.value = phone
  try {
    await request('/api/account-recovery/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ telephone: phone }),
    })
  } catch (error) {
    if (error.code === 'account_recovery_locked') setRecoveryCooldown(error.retryAfter, phone)
    if (error.code === 'phone_not_found' || error.status === 404) {
      showToast(t('toast.phone_not_found'), 'error')
      return
    }
    showToast(error.message, 'error')
    return
  }
  recoveryStep.value = 2
  showToast(t('toast.recovery_requested'))
}

async function verifyRecoveryCode() {
  if (recoverySubmitting.value) return
  recoverySubmitting.value = true
  dismissToast()
  try {
    const data = await request('/api/account-recovery/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ telephone: recoveryPhone.value, code: recoveryCode.value }),
    })
    recoveryMode.value = false
    recoveryCode.value = ''
    applyProfile(data)
    showToast(t('toast.recovery_success'), 'success')
  } catch (error) {
    if (error.code === 'account_recovery_locked') setRecoveryCooldown(error.retryAfter, recoveryPhone.value)
    if (error.code === 'phone_not_found' || error.status === 404) {
      recoveryStep.value = 1
      recoveryCode.value = ''
      showToast(t('toast.phone_not_found'), 'error')
      return
    }
    showToast(error.message, 'error')
  } finally {
    recoverySubmitting.value = false
  }
}

async function returnToRegistration() {
  if (returningToRegistration.value) return
  returningToRegistration.value = true
  notice.value = ''
  try {
    const state = await request('/api/registration/cooldown', { method: 'POST' })
    setCooldown(state.remainingSeconds)
    resetRegistration()
    recoveryMode.value = false
    step.value = 1
  } catch (error) {
    if (error.retryAfter > 0) setCooldown(error.retryAfter)
    notice.value = error.message
  } finally {
    returningToRegistration.value = false
  }
}

async function continueFromProfile() {
  if (submittingProfile.value || !sessionReady.value) return
  if (!user.value && cooldownSeconds.value > 0) return
  notice.value = ''
  submittingProfile.value = true
  try {
    if (!user.value) {
      const data = await request('/api/users/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile.value),
      })
      setCooldown(data.cooldownSeconds)
      applyProfile(data)
    } else {
      const data = await request('/api/users/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile.value),
      })
      applyProfile(data)
    }
  } catch (error) {
    notice.value = error.message
  } finally {
    submittingProfile.value = false
  }
}

async function saveText() {
  notice.value = ''
  try {
    const saved = await request('/api/contents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texte: texte.value, row_version: rowVersion.value }),
    })
    rowVersion.value = saved.rowVersion
    notice.value = t('toast.text_saved')
  } catch (error) { notice.value = error.message }
}

async function uploadPhoto(event) {
  const file = event.target.files?.[0]
  if (!file || !user.value) return
  if (photos.value.length >= maxPhotos) {
    notice.value = t('toast.max_photos')
    return
  }
  const occupiedOrders = new Set([
    ...photos.value.map((photo) => Number(photo.order)),
    ...Object.entries(uploading.value)
      .filter(([, progress]) => progress < 100)
      .map(([activeOrder]) => Number(activeOrder)),
  ])
  const order = photoSlots.value.find((slot) => !occupiedOrders.has(slot.order))?.order
  if (!order) {
    notice.value = t('toast.slots_used')
    event.target.value = ''
    return
  }
  const key = `${user.value.code}-${order}-${crypto.randomUUID()}`
  uploading.value[order] = 0
  const form = new FormData()
  form.append('file', file)
  try {
    const xhr = new XMLHttpRequest()
    const result = await new Promise((resolve, reject) => {
      xhr.open('POST', `${api}/api/photos/upload?order=${order}&idempotence_key=${encodeURIComponent(key)}`)
      xhr.withCredentials = true
      xhr.upload.onprogress = (progress) => {
        uploading.value[order] = progress.lengthComputable
          ? Math.round((progress.loaded / progress.total) * 100)
          : 0
      }
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve(JSON.parse(xhr.responseText))
        else {
          try {
            const data = JSON.parse(xhr.responseText)
            reject(new Error(apiErrorMessage(data.detail, 'Téléversement impossible.')))
          } catch (_) { reject(new Error('Téléversement impossible.')) }
        }
      }
      xhr.onerror = () => reject(new Error('Problème réseau pendant le téléversement.'))
      xhr.send(form)
    })
    photos.value = [
      ...photos.value.filter((photo) => photo.order !== result.order),
      {
        name: result.name,
        order: result.order,
        status: result.status,
        url: `${api}/storage/originals/${result.name}`,
        thumbnail: `${api}/storage/thumbnails/${result.name.replace(/\.[^.]+$/, '')}_thumb${result.name.substring(result.name.lastIndexOf('.'))}`,
      },
    ].sort((a, b) => a.order - b.order)
    uploading.value[order] = 100
  } catch (error) {
    delete uploading.value[order]
    notice.value = error.message
  }
  event.target.value = ''
}

async function removePhoto(photo) {
  try {
    await request(`/api/photos/${encodeURIComponent(photo.name)}`, { method: 'DELETE' })
    photos.value = photos.value.filter((item) => item.name !== photo.name)
  } catch (error) { notice.value = error.message }
}

async function loadPreview() {
  await saveText()
  try {
    const preview = await request('/api/contents/preview')
    if (!preview || !preview.content) {
      throw new Error('Réponse du serveur incomplète : aperçu du contenu indisponible.')
    }
    user.value = preview
    texte.value = user.value.content.texte
    photos.value = user.value.content.photos.map((photo) => ({
      ...photo,
      url: photo.url.startsWith('http') ? photo.url : `${api}${photo.url}`,
      thumbnail: photo.thumbnail.startsWith('http') ? photo.thumbnail : `${api}${photo.thumbnail}`,
    }))
    step.value = 3
  } catch (error) { notice.value = error.message }
}

async function validate() {
  try {
    await request('/api/contents/validate', { method: 'POST' })
    step.value = 4
  } catch (error) { notice.value = error.message }
}

onMounted(() => {
  restoreRecoveryCooldown()
  loadStatus()
  loadRegistrationSession()
  loadAccountSession()
  document.addEventListener('mousedown', handleOutsideClick)
})
onBeforeUnmount(() => {
  if (cooldownTimer) clearInterval(cooldownTimer)
  if (recoveryCooldownTimer) clearInterval(recoveryCooldownTimer)
  if (toastTimer) clearTimeout(toastTimer)
  document.removeEventListener('mousedown', handleOutsideClick)
})
</script>

<template>
  <main class="collect-shell">
    <div class="brand">
      <span class="brand-mark">QC</span>
      <b>{{ t('app.brand') }}</b>
      <div ref="langFieldRef" class="lang-select">
        <button type="button" class="lang-trigger" :aria-expanded="langDropdownOpen" :aria-label="t('lang.label')"
          aria-haspopup="listbox" @click.prevent="toggleLangDropdown">
          <span :class="`fi fi-${langFlag(lang)}`" class="flag"></span>
          <span class="lang-code">{{ langLabel(lang) }}</span>
          <span class="chevron" aria-hidden="true">▾</span>
        </button>

        <div v-if="langDropdownOpen" class="lang-dropdown" role="listbox">
          <button v-for="code in supported" :key="code" type="button" role="option" class="lang-option"
            :class="{ active: code === lang }" :aria-selected="code === lang" @click="selectLanguage(code)">
            <span :class="`fi fi-${langFlag(code)}`" class="flag"></span>
            <span class="lang-code">{{ langLabel(code) }}</span>
          </button>
        </div>
      </div>
    </div>

    <section v-if="!publication.active" class="closed-card">
      <div class="closed-icon">!</div>
      <h1>{{ t('closed.title') }}</h1>
      <p>{{ publication.message || t('closed.muted') }}</p>
    </section>

    <section v-else class="collect-card">
      <template v-if="recoveryMode">
        <div class="panel recovery-panel">
          <p class="eyebrow">{{ t('recovery.eyebrow') }}</p>
          <template v-if="recoveryStep === 1">
            <h1>{{ t('recovery.title') }}</h1>
            <p class="muted">{{ t('recovery.muted') }}</p>
            <form @submit.prevent="continueRecovery">
              <label class="full-field">
                {{ t('recovery.phone') }}
                <input v-model.trim="recoveryPhone" type="tel" autocomplete="tel" placeholder="+261 34 00 000 00" />
              </label>
              <div class="recovery-actions">
                <button type="button" class="ghost" @click="backToRegistration">{{ t('recovery.back') }}</button>
                <button type="submit" class="primary">{{ t('recovery.continue') }}</button>
              </div>
            </form>
          </template>
          <template v-else>
            <h1>{{ t('recovery.verify_title') }}</h1>
            <p class="muted">{{ t('recovery.verify_muted') }}</p>
            <form @submit.prevent="verifyRecoveryCode">
              <label class="full-field">
                {{ t('recovery.code') }}
                <input v-model.trim="recoveryCode" type="text" inputmode="numeric" autocomplete="one-time-code"
                  maxlength="6" pattern="[0-9]{6}" placeholder="000000" />
              </label>
              <div class="recovery-actions">
                <button type="button" class="ghost" :disabled="recoverySubmitting"
                  @click="recoveryStep = 1; notice = ''">
                  {{ t('recovery.back') }}
                </button>
                <button type="submit" class="primary" :disabled="!recoveryCode || recoverySubmitting">
                  {{ recoverySubmitting ? t('recovery.verifying') : t('recovery.continue') }}
                </button>
              </div>
            </form>
          </template>
        </div>
      </template>
      <template v-else>
        <div class="steps">
          <div :class="{ active: currentStep >= 1, done: currentStep > 1 }"><span>1</span><small>{{ t('steps.profile')
              }}</small></div>
          <div :class="{ active: currentStep >= 2, done: currentStep > 2 }"><span>2</span><small>{{ t('steps.content')
              }}</small></div>
          <div :class="{ active: currentStep >= 3, done: currentStep > 3 }"><span>3</span><small>{{ t('steps.preview')
              }}</small></div>
        </div>

        <div v-if="notice" class="notice">{{ notice }}</div>
        <div v-if="step === 1 && cooldownSeconds > 0" class="notice">
          {{ t('notice.new_profile_cooldown', { time: formattedCooldown }) }}
        </div>
        <div v-if="step === 1 && recoveryCooldownSeconds > 0" class="notice">
          {{ t('notice.recovery_cooldown', { time: formattedRecoveryCooldown }) }}
        </div>

        <div v-if="step === 1" class="panel">
          <p class="eyebrow">{{ t('step1.eyebrow') }}</p>
          <h1>{{ t('step1.title') }}</h1>
          <p class="muted">{{ t('step1.muted') }}</p>
          <div class="field-grid">
            <label>
              {{ t('field.nom') }}
              <input v-model.trim="profile.nom" maxlength="100" :placeholder="t('field.nom.placeholder')" />
            </label>
            <label>
              {{ t('field.prenoms') }}
              <input v-model.trim="profile.prenoms" maxlength="150" :placeholder="t('field.prenoms.placeholder')" />
            </label>

            <label for="phone-number-input">
              {{ t('field.telephone') }}
              <span ref="phoneFieldRef" class="phone-field" @keydown.escape="dropdownOpen = false">
                <button type="button" class="phone-prefix" :disabled="!!user" :aria-expanded="dropdownOpen"
                  aria-haspopup="listbox" @click.prevent="toggleDropdown">
                  <span :class="`fi fi-${selectedCountry.iso2.toLowerCase()}`" class="flag"></span>
                  <span class="iso">{{ selectedCountry.iso2 }}</span>
                  <span class="dial">{{ selectedCountry.dial }}</span>
                  <span class="chevron" aria-hidden="true">▾</span>
                </button>

                <input id="phone-number-input" ref="phoneInputRef" v-model="localPhoneInput" type="tel"
                  inputmode="numeric" autocomplete="tel-national"
                  :maxlength="localPhoneFocused ? selectedCountry.localLength : null"
                  :placeholder="selectedCountry.placeholder" :readonly="!!user" @focus="onPhoneFocus"
                  @blur="onPhoneBlur" />

                <div v-if="dropdownOpen" class="phone-dropdown" role="listbox">
                  <button v-for="c in countries" :key="c.iso2" type="button" role="option" class="phone-option"
                    :class="{ active: c.iso2 === countryCode }" :aria-selected="c.iso2 === countryCode"
                    @click="selectCountry(c)">
                    <span :class="`fi fi-${c.iso2.toLowerCase()}`" class="flag"></span>
                    <span class="iso">{{ c.iso2 }}</span>
                    <span class="dial">{{ c.dial }}</span>
                    <span class="name">{{ c.name }}</span>
                  </button>
                </div>
              </span>
            </label>
          </div>
          <div class="profile-actions">
            <button class="primary"
              :disabled="!profile.nom || !profile.prenoms || !profile.telephone || !sessionReady || submittingProfile || (!user && cooldownSeconds > 0)"
              @click="continueFromProfile">
              {{ !user && cooldownSeconds > 0
                ? `${t('button.confirm')} · ${formattedCooldown}`
                : user ? t('button.save_changes') : t('button.continue') }}
            </button>
            <button type="button" class="secondary" :disabled="recoveryCooldownSeconds > 0" @click="startRecovery">
              {{ recoveryCooldownSeconds > 0
                ? `${t('button.already_registered')} · ${formattedRecoveryCooldown}`
                : t('button.already_registered') }}
            </button>
          </div>
        </div>

        <div v-else-if="step === 2" class="panel">
          <p class="eyebrow">{{ t('step2.eyebrow') }}</p>
          <h1>{{ t('step2.title') }}</h1>
          <label class="full-field">
            <span>{{ t('step2.text_label') }} <b>{{ texte.length }} / 5000</b></span>
            <textarea v-model="texte" maxlength="5000" rows="7" :placeholder="t('step2.text_placeholder')"></textarea>
          </label>
          <button class="secondary" @click="saveText">{{ t('step2.save_text') }}</button>

          <div class="photo-head">
            <div>
              <h2>{{ t('step2.photos_title') }}</h2>
              <p>{{ t('step2.photos_muted') }}</p>
            </div>
            <label class="upload-button" v-if="photos.length < maxPhotos">
              {{ t('step2.add_photo') }}
              <input type="file" accept="image/jpeg,image/png,image/webp"
                @click="($event) => ($event.target.value = '')" @change="uploadPhoto" />
            </label>
          </div>
          <div class="photo-grid">
            <div v-for="slot in photoSlots" :key="slot.order" :class="slot.photo ? 'photo-item' : 'photo-empty'">
              <template v-if="slot.photo">
                <img
                  :src="slot.photo.thumbnail?.startsWith('http') ? slot.photo.thumbnail : `${api}${slot.photo.thumbnail}`"
                  :alt="slot.photo.name" />
                <button type="button" :aria-label="t('aria.delete_photo')" @click="removePhoto(slot.photo)">×</button>
              </template>
              <template v-else>{{ t('step2.photo_placeholder', { n: slot.order }) }}</template>
            </div>
          </div>
          <div v-for="(progress, order) in uploading" :key="order" v-show="progress < 100" class="progress-row">
            <span>Photo {{ order }}</span>
            <div><i :style="{ width: `${progress}%` }"></i></div><b>{{ progress }}%</b>
          </div>
          <div class="actions">
            <button class="ghost" @click="step = 1">{{ t('step2.back') }}</button>
            <button class="primary" @click="loadPreview">{{ t('step2.preview') }}</button>
          </div>
        </div>

        <div v-else-if="step === 3" class="panel preview-panel">
          <p class="eyebrow">{{ t('step3.eyebrow') }}</p>
          <h1>{{ t('step3.title') }}</h1>
          <div class="preview-info">
            <div><small>{{ t('step3.id') }}</small><b>{{ user.code }}</b></div>
            <div><small>{{ t('step3.full_name') }}</small><b>{{ user.nom }} {{ user.prenoms }}</b></div>
            <div><small>{{ t('step3.phone') }}</small><b>{{ user.telephone }}</b></div>
          </div>
          <div class="preview-text"><small>{{ t('step3.your_text') }}</small>
            <p>{{ texte }}</p>
          </div>
          <div class="photo-grid preview">
            <img v-for="photo in orderedPhotos" :key="photo.name" :src="photo.url" :alt="photo.name" />
          </div>
          <div class="actions">
            <button class="ghost" @click="step = 2">{{ t('step3.edit') }}</button>
            <button class="primary" @click="validate">{{ t('step3.validate') }}</button>
          </div>
        </div>

        <div v-else class="panel success-panel">
          <div class="success-icon">✓</div>
          <p class="eyebrow">{{ t('success.eyebrow') }}</p>
          <h1>{{ t('success.title') }}</h1>
          <p>{{ t('success.muted') }}</p>
          <button class="secondary" :disabled="returningToRegistration" @click="returnToRegistration">
            {{ returningToRegistration ? t('success.returning') : t('success.back') }}
          </button>
        </div>
      </template>
    </section>

    <div v-if="toast" :class="['collect-toast', toast.type]" :role="toast.type === 'error' ? 'alert' : 'status'"
      aria-live="polite">
      <span>{{ toast.message }}</span>
      <button type="button" :aria-label="t('aria.close_toast')" @click="dismissToast">×</button>
    </div>
  </main>
</template>
