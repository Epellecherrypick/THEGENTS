import { useEffect, useState } from 'react'
import { ArrowRight, Check, X } from 'lucide-react'
import { api, currency } from './api.js'
import Captcha from './Captcha.jsx'

function AccountPanel({ initialMode = 'account', paymentReference, user, setUser, logout, cart = [], onClose, onComplete, adminOnly = false }) {
  const [view, setView] = useState(initialMode === 'payment' ? 'payment' : initialMode === 'checkout' && user ? 'checkout' : user ? 'profile' : 'login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [orders, setOrders] = useState([])
  const [receipt, setReceipt] = useState(null)
  const [captchaConfig, setCaptchaConfig] = useState(null)
  const [captcha, setCaptcha] = useState('')
  const [captchaVersion, setCaptchaVersion] = useState(0)
  const [code, setCode] = useState('')
  const [shipping, setShipping] = useState({ address: '', city: '', state: '', country: 'Nigeria', phone: '' })
  const [checkoutKey] = useState(() => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join(''))
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0)

  useEffect(() => {
    api('/auth/config').then(setCaptchaConfig).catch(() => setCaptchaConfig({ ready: false }))
  }, [])

  useEffect(() => {
    if (initialMode !== 'payment' || !paymentReference) return
    let active = true
    api('/checkout/confirm', { method: 'POST', body: { reference: paymentReference } })
      .then((data) => {
        if (!active) return
        setReceipt(data.order); setView('receipt'); onComplete?.()
      }).catch((error) => { if (active) setMessage(error.message) })
    return () => { active = false }
  }, [initialMode, paymentReference, onComplete])

  useEffect(() => {
    const close = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])

  useEffect(() => {
    if (view !== 'profile' || !user) return
    let active = true
    api('/me/orders').then((data) => { if (active) setOrders(data.orders) })
      .catch((error) => { if (active) setMessage(error.message) })
    return () => { active = false }
  }, [view, user])

  const switchView = (next) => { setView(next); setMessage(''); setPassword(''); setCode(''); resetCaptcha() }
  const resetCaptcha = () => { setCaptcha(''); setCaptchaVersion((value) => value + 1) }
  const captchaReady = captchaConfig?.ready && (!captchaConfig.siteKey || Boolean(captcha))
  const run = async (action) => {
    if (busy) return
    setBusy(true)
    setMessage('')
    try { await action() } catch (error) { setMessage(error.message || 'Something went wrong. Please try again.') }
    finally { setBusy(false) }
  }
  const authenticate = (event) => {
    event.preventDefault()
    run(async () => {
      let data
      try {
        data = await api(`/auth/${view === 'register' ? 'register' : 'login'}`, {
          method: 'POST', body: { name, email, password, captcha },
        })
      } catch (error) {
        if (error.code === 'EMAIL_VERIFICATION_REQUIRED') { setView('verify'); return }
        throw error
      } finally { resetCaptcha() }
      if (data.verificationRequired) { setView('verify'); setMessage('Enter the code sent to your email and your registration password.'); return }
      setUser(data.user)
      if (adminOnly && data.user.role === 'admin') { window.location.reload(); return }
      switchView(initialMode === 'checkout' ? 'checkout' : 'profile')
    })
  }
  const sendCode = (purpose) => run(async () => {
    try { await api('/auth/code', { method: 'POST', body: { email, purpose, captcha } }) }
    finally { resetCaptcha() }
    if (purpose === 'reset') { setView('reset'); setCode(''); setPassword('') }
    setMessage('If the account is eligible, a code will be sent. Check your inbox and spam folder.')
  })
  const finishCode = (event) => {
    event.preventDefault()
    run(async () => {
      const data = await api(view === 'verify' ? '/auth/verify-email' : '/auth/reset-password', {
        method: 'POST', body: { email, password, code },
      })
      if (view === 'verify') {
        setUser(data.user)
        switchView(initialMode === 'checkout' ? 'checkout' : 'profile')
      } else { switchView('login'); setMessage('Password updated. Please sign in.') }
    })
  }
  const saveName = (event) => {
    event.preventDefault()
    run(async () => {
      const data = await api('/me', { method: 'PATCH', body: { name } })
      setUser(data.user)
      switchView('profile')
    })
  }
  const checkout = (event) => {
    event.preventDefault()
    run(async () => {
      const data = await api('/checkout/paystack', {
        method: 'POST', body: { checkoutKey, shipping, items: cart.map(({ id, variantId, size, quantity }) => ({ id, variantId, size, quantity })) },
      })
      window.location.assign(data.url)
    })
  }
  const signOut = () => run(async () => {
    await logout()
    if (adminOnly) { window.location.reload(); return }
    switchView('login')
  })
  const title = { login: 'Sign in', register: 'Create account', profile: 'Your profile', edit: 'Edit profile', checkout: 'Checkout', receipt: 'Payment receipt',
    verify: 'Verify email', forgot: 'Forgot password', reset: 'Reset password', payment: 'Confirm payment' }[view]
  const captchaField = captchaConfig?.siteKey && <Captcha key={captchaVersion} siteKey={captchaConfig.siteKey} onToken={setCaptcha} />

  return <div className="panel-backdrop demo-backdrop" onClick={onClose}>
    <section className="side-panel demo-experience" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
      <div className="panel-heading"><h2>{title}</h2><button autoFocus className="icon-button" onClick={onClose} aria-label="Close account panel"><X size={22} /></button></div>
      {(view === 'login' || view === 'register') && <form className="demo-form" onSubmit={authenticate}>
        {view === 'register' && <label>Your name<input required maxLength={120} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></label>}
        <label>Email<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input required type="password" minLength={view === 'register' ? 12 : undefined} maxLength={128} autoComplete={view === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {view === 'register' && <small>Use at least 12 characters.</small>}
        {captchaField}
        {captchaConfig?.ready === false && <p role="alert">Authentication verification is temporarily unavailable.</p>}
        <button className="panel-action" disabled={busy || !captchaReady}>{view === 'register' ? 'Create account' : 'Sign in'} <ArrowRight size={16} /></button>
        {!adminOnly && <button type="button" className="plain-action" onClick={() => switchView(view === 'login' ? 'register' : 'login')}>{view === 'login' ? 'Create an account' : 'Back to sign in'}</button>}
        {view === 'login' && <button type="button" className="plain-action" onClick={() => switchView('forgot')}>Forgot password?</button>}
      </form>}
      {view === 'forgot' && <form className="demo-form" onSubmit={(event) => { event.preventDefault(); sendCode('reset') }}>
        <label>Email<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        {captchaField}
        <button className="panel-action" disabled={busy || !captchaReady}>Send reset code</button>
        <button type="button" className="plain-action" onClick={() => switchView('login')}>Back to sign in</button>
      </form>}
      {(view === 'verify' || view === 'reset') && <>
        <form className="demo-form" onSubmit={finishCode}>
          <p>Enter the six-digit code sent to {email}.</p>
          <label>Code<input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} /></label>
          <label>{view === 'verify' ? 'Registration password' : 'New password'}<input required type="password" minLength={12} maxLength={128}
            autoComplete={view === 'verify' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <button className="panel-action" disabled={busy}>{view === 'verify' ? 'Verify and sign in' : 'Update password'}</button>
        </form>
        {captchaField}
        <button className="plain-action" disabled={busy || !captchaReady} onClick={() => sendCode(view === 'verify' ? 'verify' : 'reset')}>Resend code</button>
        <button className="plain-action" onClick={() => switchView('login')}>Back to sign in</button>
      </>}
      {view === 'profile' && user && <div className="demo-form">
        <div className="demo-profile"><strong>{user.name}</strong><span>{user.email}</span></div>
        {user.role === 'admin' && <a className="plain-action" href="/admin">Open admin dashboard</a>}
        <button className="plain-action" onClick={() => { setName(user.name); switchView('edit') }}>Edit display name</button>
        <h3>Order history</h3>
        {orders.length ? orders.map((order) => <div className="demo-order" key={order.id}><span>{order.status} · {order.paymentState}<small>{new Date(order.createdAt).toLocaleDateString()}</small></span><strong>{currency(order.total)}</strong></div>) : <p>No orders yet.</p>}
        <button className="panel-action" disabled={busy} onClick={signOut}>Sign out</button>
      </div>}
      {view === 'edit' && user && <form className="demo-form" onSubmit={saveName}>
        <label>Display name<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <button className="panel-action" disabled={busy}>Save name</button>
        <button type="button" className="plain-action" onClick={() => switchView('profile')}>Cancel</button>
      </form>}
      {view === 'checkout' && user && <form className="demo-form" onSubmit={checkout}>
        <p>Review your bag before continuing to secure Paystack checkout.</p>
        {cart.map((item) => <div className="demo-order" key={item.cartKey || item.id}><span>{item.name} {[item.color, item.size].filter(Boolean).join(' · ')} × {item.quantity}</span><strong>{currency(item.price * item.quantity)}</strong></div>)}
        <div className="demo-order"><strong>Estimated total</strong><strong>{currency(subtotal)}</strong></div>
        <h3>Delivery details</h3>
        {Object.entries({ address: 'Street address', city: 'City', state: 'State', country: 'Country', phone: 'Phone number' }).map(([field, label]) =>
          <label key={field}>{label}<input required maxLength={200} type={field === 'phone' ? 'tel' : 'text'}
            value={shipping[field]} onChange={(event) => setShipping((current) => ({ ...current, [field]: event.target.value }))} /></label>)}
        <button className="panel-action" disabled={busy || !cart.length}>Continue to payment</button>
      </form>}
      {view === 'payment' && <div className="demo-form"><p>Checking your payment with Paystack.</p>
        {message && <button className="panel-action" onClick={() => window.location.reload()}>Retry confirmation</button>}</div>}
      {view === 'receipt' && receipt && <div className="demo-form">
        <div className="demo-success"><Check size={22} /> {receipt.paymentState === 'Review' ? 'Payment received, order under review' : 'Payment confirmed'}</div>
        <p>Order {receipt.id}</p><div className="demo-order"><span>Total</span><strong>{currency(receipt.total)}</strong></div>
        <button className="panel-action" onClick={onClose}>Close receipt</button>
      </div>}
      {message && <p className="demo-message" role="alert">{message}</p>}
    </section>
  </div>
}

export default AccountPanel
