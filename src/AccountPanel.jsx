import { useEffect, useState } from 'react'
import { ArrowRight, Check, X } from 'lucide-react'
import { api, currency } from './api.js'
import { storeContact } from './storeContact.js'

function TransferInstructions() {
  return <div className="transfer-instructions">
    <strong>Transfer to {storeContact.bank}</strong>
    <span>Account name · {storeContact.accountName}</span>
    <span>Account number · <b>{storeContact.accountNumber}</b></span>
    <small>After submitting your order, use your banking app to transfer the confirmed total. The store will verify receipt.</small>
  </div>
}

function AccountPanel({ initialMode = 'account', user, setUser, logout, cart = [], onClose, onComplete, adminOnly = false }) {
  const [view, setView] = useState(initialMode === 'checkout' && user ? 'checkout' : user ? 'profile' : 'login')
  const [name, setName] = useState(user?.name || '')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [orders, setOrders] = useState([])
  const [receipt, setReceipt] = useState(null)
  const [sender, setSender] = useState({ name: user?.name || '', phone: '', accountNumber: '', transferReference: '' })
  const [shipping, setShipping] = useState({ address: '', city: '', state: '', country: 'Nigeria' })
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
      const data = await api(view === 'register' ? '/auth/register' : '/auth/login', {
        method: 'POST', body: { name, email, password },
      })
      setUser(data.user)
      if (adminOnly && data.user.role === 'admin') { window.location.reload(); return }
      setSender((current) => ({ ...current, name: current.name || data.user.name }))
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
  const changePassword = (event) => {
    event.preventDefault()
    run(async () => {
      await api('/me/password', { method: 'POST', body: { currentPassword: password, newPassword } })
      setNewPassword('')
      switchView('profile')
      setMessage('Password updated. Other sessions have been signed out.')
    })
  }
  const checkout = (event) => {
    event.preventDefault()
    run(async () => {
      const data = await api('/checkout/opay', {
        method: 'POST', body: { checkoutKey, sender, shipping,
          items: cart.map(({ id, variantId, size, quantity }) => ({ id, variantId, size, quantity })) },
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
  const title = { login: 'Sign in', register: 'Create account', profile: 'Your profile', edit: 'Edit profile', password: 'Change password',
    checkout: 'Manual OPay checkout', receipt: 'Order submitted' }[view]
  const helpUrl = storeContact.whatsappUrl + '?text=' + encodeURIComponent('Hello, I need help with my THEGENTS account.')

  return <div className="panel-backdrop demo-backdrop" onClick={onClose}>
    <section className="side-panel demo-experience" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
      <div className="panel-heading"><h2>{title}</h2><button autoFocus className="icon-button" onClick={onClose} aria-label="Close account panel"><X size={22} /></button></div>
      {(view === 'login' || view === 'register') && <form className="demo-form" onSubmit={authenticate}>
        {view === 'register' && <label>Your name<input required maxLength={120} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></label>}
        <label>Email<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input required type="password" minLength={view === 'register' ? 12 : undefined} maxLength={128}
          autoComplete={view === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {view === 'register' && <small>Use at least 12 characters.</small>}
        <button className="panel-action" disabled={busy}>{view === 'register' ? 'Create account' : 'Sign in'} <ArrowRight size={16} /></button>
        {!adminOnly && <button type="button" className="plain-action" onClick={() => switchView(view === 'login' ? 'register' : 'login')}>{view === 'login' ? 'Create an account' : 'Back to sign in'}</button>}
        {view === 'login' && <a className="plain-action" href={helpUrl} target="_blank" rel="noreferrer">Need password help? Contact us on WhatsApp</a>}
      </form>}
      {view === 'profile' && user && <div className="demo-form">
        <div className="demo-profile"><strong>{user.name}</strong><span>{user.email}</span></div>
        {user.role === 'admin' && <a className="plain-action" href="/admin">Open admin dashboard</a>}
        <button className="plain-action" onClick={() => { setName(user.name); switchView('edit') }}>Edit display name</button>
        <button className="plain-action" onClick={() => switchView('password')}>Change password</button>
        <h3>Order history</h3>
        {orders.length ? orders.map((order) => <div key={order.id}><div className="demo-order"><span>{order.status} · {order.paymentState}
          <small>{order.id} · {new Date(order.createdAt).toLocaleDateString()}</small></span><strong>{currency(order.total)}</strong></div>
          {order.payment === 'OPay' && order.paymentState === 'Pending' && <TransferInstructions />}</div>) : <p>No orders yet.</p>}
        <button className="panel-action" disabled={busy} onClick={signOut}>Sign out</button>
      </div>}
      {view === 'edit' && user && <form className="demo-form" onSubmit={saveName}>
        <label>Display name<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <button className="panel-action" disabled={busy}>Save name</button>
        <button type="button" className="plain-action" onClick={() => switchView('profile')}>Cancel</button>
      </form>}
      {view === 'password' && user && <form className="demo-form" onSubmit={changePassword}>
        <label>Current password<input required type="password" maxLength={128} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <label>New password<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
        <button className="panel-action" disabled={busy}>Update password</button>
        <button type="button" className="plain-action" onClick={() => { setNewPassword(''); switchView('profile') }}>Cancel</button>
      </form>}
      {view === 'checkout' && user && <form className="demo-form" onSubmit={checkout}>
        {cart.map((item) => <div className="demo-order" key={item.cartKey || item.id}><span>{item.name} {[item.color, item.size].filter(Boolean).join(' · ')} × {item.quantity}</span><strong>{currency(item.price * item.quantity)}</strong></div>)}
        <div className="demo-order"><strong>Order total</strong><strong>{currency(subtotal)}</strong></div>
        <TransferInstructions />
        <h3>Transfer sender details</h3>
        <label>Sender name<input required maxLength={120} value={sender.name} onChange={(event) => setSender({ ...sender, name: event.target.value })} /></label>
        <label>Phone number<input required type="tel" maxLength={25} value={sender.phone} onChange={(event) => setSender({ ...sender, phone: event.target.value })} /></label>
        <label>Sender account number<input required inputMode="numeric" pattern="[0-9]{10}" maxLength={10} value={sender.accountNumber} onChange={(event) => setSender({ ...sender, accountNumber: event.target.value })} /></label>
        <label>Transfer reference (optional)<input maxLength={100} value={sender.transferReference} onChange={(event) => setSender({ ...sender, transferReference: event.target.value })} /></label>
        <small>Never enter a bank PIN, password or OTP.</small>
        <h3>Delivery details</h3>
        {Object.entries({ address: 'Street address', city: 'City', state: 'State', country: 'Country' }).map(([field, label]) =>
          <label key={field}>{label}<input required maxLength={200} value={shipping[field]} onChange={(event) => setShipping({ ...shipping, [field]: event.target.value })} /></label>)}
        <button className="panel-action" disabled={busy || !cart.length}>Submit order details</button>
      </form>}
      {view === 'receipt' && receipt && <div className="demo-form">
        <div className="demo-success"><Check size={22} /> Order submitted for verification</div>
        <p>Order {receipt.id}</p><div className="demo-order"><span>Total</span><strong>{currency(receipt.total)}</strong></div>
        <TransferInstructions />
        <p>Transfer the total shown above. The store will check your OPay transfer before processing the order.</p>
        <button className="panel-action" onClick={onClose}>Close</button>
      </div>}
      {message && <p className="demo-message" role="alert">{message}</p>}
    </section>
  </div>
}

export default AccountPanel
