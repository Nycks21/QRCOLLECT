import { ref, computed } from 'vue'

const initialLang =
  (typeof window !== 'undefined' && (window.i18n?.lang || window.__I18N_LANG__)) || 'fr'

export const currentLang = ref(initialLang)
export const supportedLangs = ref(
  (typeof window !== 'undefined' && window.i18n?.supported) || ['fr'],
)
const tick = ref(0)

if (typeof window !== 'undefined') {
  window.addEventListener('i18n:changed', (e) => {
    currentLang.value = e.detail.lang
    supportedLangs.value = window.i18n?.supported || supportedLangs.value
    tick.value++
  })
}

export function useI18n() {
  const t = (key, params) => {
    void tick.value // dépendance réactive : re-render au changement de langue
    return typeof window !== 'undefined' && typeof window.t === 'function'
      ? window.t(key, params)
      : key
  }

  const setLanguage = (code) => {
    if (typeof window !== 'undefined' && window.i18n?.setLanguage) {
      window.i18n.setLanguage(code)
    }
  }

  return {
    t,
    lang: currentLang,
    supported: supportedLangs,
    setLanguage,
  }
}
