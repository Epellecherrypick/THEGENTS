import { useEffect, useRef, useState } from 'react'

let loader
function loadCaptcha() {
  if (window.grecaptcha?.render) return Promise.resolve(window.grecaptcha)
  if (!loader) loader = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://www.google.com/recaptcha/api.js?render=explicit'
    script.async = true
    script.onload = () => window.grecaptcha?.ready(() => resolve(window.grecaptcha))
    script.onerror = () => { loader = null; reject(new Error('CAPTCHA could not load.')) }
    document.head.appendChild(script)
  })
  return loader
}

export default function Captcha({ siteKey, onToken }) {
  const container = useRef(null)
  const callback = useRef(onToken)
  const [error, setError] = useState('')
  useEffect(() => { callback.current = onToken }, [onToken])
  useEffect(() => {
    if (!siteKey) return
    let active = true
    let widget
    loadCaptcha().then((captcha) => {
      if (!active || !container.current) return
      widget = captcha.render(container.current, {
        sitekey: siteKey, callback: (token) => callback.current(token),
        'expired-callback': () => callback.current(''),
        'error-callback': () => { callback.current(''); setError('CAPTCHA could not load. Please refresh.') },
      })
    }).catch(() => { if (active) setError('CAPTCHA could not load. Please refresh.') })
    return () => {
      active = false
      if (widget !== undefined) window.grecaptcha?.reset(widget)
    }
  }, [siteKey])
  return siteKey ? <div><div ref={container} />{error && <p role="alert">{error}</p>}</div> : null
}
