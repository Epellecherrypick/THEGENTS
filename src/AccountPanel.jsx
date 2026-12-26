import { useEffect, useState } from 'react'
import { ArrowRight, Check, X } from 'lucide-react'
import { api, currency } from './api.js'

function AccountPanel({ initialMode = 'account', user, setUser, logout, cart = [], onClose, onComplete, adminOnly = false }) {
  const [view, setView] = useState(initialMode === 'checkout' && user ? 'checkout' : user ? 'profile' : 'login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [orders, setOrders] = useState([])
  const [receipt, setReceipt] = useState(null)
  const [checkoutKey] = useState(() => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join(''))
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0)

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

  const switchView = (next) => { setView(next); setMessage(''); setPassword('') }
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
      const data = await api(`/auth/${view === 'register' ? 'register' : 'login'}`, {
        method: 'POST', body: { name, email, password },
      })
      setUser(data.user)
      if (adminOnly && data.user.role === 'admin') { window.location.reload(); return }
      switchView(initialMode === 'checkout' ? 'checkout' : 'profile')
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
      const data = await api('/checkout/demo', {
        method: 'POST', body: { checkoutKey, items: cart.map(({ id, variantId, size, quantity }) => ({ id, variantId, size, quantity })) },
      })
      setReceipt(data.order)
      setView('receipt')
      onComplete?.()
    })
  }
  const signOut = () => run(async () => {
    await logout()
    if (adminOnly) { window.location.reload(); return }
    switchView('login')
  })
  const title = { login: 'Sign in', register: 'Create account', profile: 'Your profile', edit: 'Edit profile', checkout: 'Demo checkout', receipt: 'Demo receipt' }[view]

  return <div className="panel-backdrop demo-backdrop" onClick={onClose}>
    <section className="side-panel demo-experience" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
      <div className="panel-heading"><h2>{title}</h2><button autoFocus className="icon-button" onClick={onClose} aria-label="Close account panel"><X size={22} /></button></div>
      {(view === 'login' || view === 'register') && <form className="demo-form" onSubmit={authenticate}>
        {view === 'register' && <label>Your name<input required maxLength={120} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></label>}
        <label>Email<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input required type="password" minLength={view === 'register' ? 12 : undefined} maxLength={128} autoComplete={view === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {view === 'register' && <small>Use at least 12 characters.</small>}
        <button className="panel-action" disabled={busy}>{view === 'register' ? 'Create account' : 'Sign in'} <ArrowRight size={16} /></button>
        {!adminOnly && <button type="button" className="plain-action" onClick={() => switchView(view === 'login' ? 'register' : 'login')}>{view === 'login' ? 'Create an account' : 'Back to sign in'}</button>}
      </form>}
      {view === 'profile' && user && <div className="demo-form">
        <div className="demo-profile"><strong>{user.name}</strong><span>{user.email}</span></div>
        {user.role === 'admin' && <a className="plain-action" href="/admin">Open admin dashboard</a>}
        <button className="plain-action" onClick={() => { setName(user.name); switchView('edit') }}>Edit display name</button>
        <h3>Order history</h3>
        {orders.length ? orders.map((order) => <div className="demo-order" key={order.id}><span>{order.status} · Demo<small>{new Date(order.createdAt).toLocaleDateString()}</small></span><strong>{currency(order.total)}</strong></div>) : <p>No orders yet.</p>}
        <button className="panel-action" disabled={busy} onClick={signOut}>Sign out</button>
      </div>}
      {view === 'edit' && user && <form className="demo-form" onSubmit={saveName}>
        <label>Display name<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <button className="panel-action" disabled={busy}>Save name</button>
        <button type="button" className="plain-action" onClick={() => switchView('profile')}>Cancel</button>
      </form>}
      {view === 'checkout' && user && <form className="demo-form" onSubmit={checkout}>
        <p>Review your bag. This records a demo order. No money will be charged.</p>
        {cart.map((item) => <div className="demo-order" key={item.cartKey || item.id}><span>{item.name} {[item.color, item.size].filter(Boolean).join(' · ')} × {item.quantity}</span><strong>{currency(item.price * item.quantity)}</strong></div>)}
        <div className="demo-order"><strong>Estimated total</strong><strong>{currency(subtotal)}</strong></div>
        <button className="panel-action" disabled={busy || !cart.length}>Place demo order</button>
      </form>}
      {view === 'receipt' && receipt && <div className="demo-form">
        <div className="demo-success"><Check size={22} /> Demo order recorded</div>
        <p>Reference {receipt.id}</p><div className="demo-order"><span>Demo total</span><strong>{currency(receipt.total)}</strong></div>
        <p>No money was charged.</p><button className="panel-action" onClick={onClose}>Close receipt</button>
      </div>}
      {message && <p className="demo-message" role="alert">{message}</p>}
    </section>
  </div>
}

export default AccountPanel
