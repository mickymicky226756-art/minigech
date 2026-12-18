// Messages the BOT sends. The mini app's own texts are in public/i18n.js.
export const LANGS = ['om', 'am', 'en'];

const T = {
  welcome: {
    om: 'Baga nagaan dhuftan! Appii banuuf furtuu armaan gadii tuqaa.',
    am: 'እንኳን ደህና መጡ! መተግበሪያውን ለመክፈት ከታች ያለውን ቁልፍ ይጫኑ።',
    en: 'Welcome! Tap the button below to open the app.',
  },
  phoneSaved: {
    om: '✅ Lakkoofsi bilbilaa keessan galmaa’eera.',
    am: '✅ ስልክ ቁጥርዎ ተመዝግቧል።',
    en: '✅ Your phone number has been saved.',
  },
  received: {
    om: '⏳ Ragaan kaffaltii keessan nu gaheera. {title}: {numbers}. Yeroo mirkanaa’u isin beeksifna.',
    am: '⏳ የክፍያ ማረጋገጫዎ ደርሶናል። {title}፦ {numbers}። ሲረጋገጥ እናሳውቅዎታለን።',
    en: '⏳ We received your payment proof. {title}: {numbers}. We will tell you when it is confirmed.',
  },
  approved: {
    om: '✅ Kaffaltiin keessan mirkanaa’eera! {title}. Lakkoofsa keessan: {numbers}. Carraa gaarii!',
    am: '✅ ክፍያዎ ተረጋግጧል! {title}። ቁጥርዎ፦ {numbers}። መልካም ዕድል!',
    en: '✅ Your payment is confirmed! {title}. Your numbers: {numbers}. Good luck!',
  },
  rejected: {
    om: '❌ Kaffaltiin keessan hin mirkanoofne. {title}: {numbers}. {reason}',
    am: '❌ ክፍያዎ አልተረጋገጠም። {title}፦ {numbers}። {reason}',
    en: '❌ Your payment was not confirmed. {title}: {numbers}. {reason}',
  },
  won: {
    om: '🏆 Baga gammaddan! {title} mo’attaniittu. Lakkoofsa mo’ate: {numbers}.',
    am: '🏆 እንኳን ደስ አለዎት! {title} አሸንፈዋል። አሸናፊ ቁጥር፦ {numbers}።',
    en: '🏆 Congratulations! You won {title}. Winning number: {numbers}.',
  },
  drawn: {
    om: '🎉 Carraan {title} ba’eera. Lakkoofsi mo’ate: {numbers}.',
    am: '🎉 የ{title} ዕጣ ወጥቷል። አሸናፊ ቁጥር፦ {numbers}።',
    en: '🎉 The {title} draw is done. Winning number: {numbers}.',
  },
};

export function t(key, lang, vars = {}) {
  const s = T[key][lang] || T[key].en;
  return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '').trim();
}

export const fmtNumbers = (a) => a.map((n) => `#${n}`).join(', ');
