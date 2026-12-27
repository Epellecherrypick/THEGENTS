import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft, ArrowRight, BarChart3, ClipboardList, CreditCard, LayoutDashboard,
  Menu, Package, Pencil, Plus, Search, ShoppingBag, Trash2, Users, X,
} from 'lucide-react'
import { categories, dateLabel, dayKey, money, orderStatuses } from './adminData.js'
import AccountPanel from './AccountPanel.jsx'
import { api, uploadProductImage, useSession } from './api.js'
import './Admin.css'

const pages = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'products', label: 'Products', icon: Package },
  { id: 'purchases', label: 'Purchase history', icon: CreditCard },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'orders', label: 'Order status', icon: ClipboardList },
]

const pageFromHash = () => pages.some((page) => page.id === window.location.hash.slice(1))
  ? window.location.hash.slice(1) : 'overview'

function Status({ value }) {
  return <span className={`admin-status status-${value.toLowerCase()}`}>{value}</span>
}

function SizeFields({ sizes, onChange }) {
  const update = (index, key, value) => onChange(sizes.map((entry, i) => i === index ? { ...entry, [key]: value } : entry))
  return <div className="admin-size-fields">
    <div className="admin-field-heading"><b>Sizes and stock</b><button type="button" className="admin-secondary" disabled={sizes.length >= 30}
      onClick={() => onChange([...sizes, { size: '', stock: 0 }])}><Plus size={15} /> Add size</button></div>
    {sizes.map((entry, index) => <div className="admin-size-row" key={index}>
      <input required maxLength={30} aria-label="Size" placeholder="e.g. EU 42, M, One size" value={entry.size} onChange={(event) => update(index, 'size', event.target.value)} />
      <input required type="number" min="0" max="1000000" step="1" aria-label="Size stock" value={entry.stock} onChange={(event) => update(index, 'stock', event.target.value)} />
      <button type="button" className="admin-icon" aria-label="Remove size" onClick={() => onChange(sizes.filter((_, i) => i !== index))}><Trash2 size={16} /></button>
    </div>)}
  </div>
}

function ProductForm({ product, onSave, onClose }) {
  const [form, setForm] = useState(product
    ? { ...product, stock: product.stock ?? 0, sizes: product.sizes || [], variants: product.variants || [] }
    : { name: '', brand: '', description: '', sku: '', category: 'Shoes', price: '', stock: 0, image: '', sizes: [], variants: [] })
  const [uploading, setUploading] = useState(false)
  const [imageError, setImageError] = useState('')
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }))
  const updateVariant = (index, key, value) => setForm((current) => ({
    ...current, variants: current.variants.map((variant, i) => i === index ? { ...variant, [key]: value } : variant),
  }))
  const addColor = () => setForm((current) => {
    const sizes = current.variants.length
      ? current.variants[0].sizes.map((entry) => ({ ...entry, stock: 0 }))
      : current.sizes
    return { ...current, sizes: [], variants: [...current.variants, { color: '', hex: '#333333', stock: 0, image: '', sizes }] }
  })
  const removeColor = (index) => setForm((current) => {
    const variants = current.variants.filter((_, i) => i !== index)
    const removed = current.variants[index]
    return { ...current, variants, sizes: variants.length ? [] : removed.sizes, stock: variants.length ? current.stock : removed.stock }
  })
  const selectImage = async (event, index) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploading(true)
    setImageError('')
    try {
      const url = await uploadProductImage(file)
      if (index === undefined) update('image', url)
      else updateVariant(index, 'image', url)
    } catch (error) {
      setImageError(error.message)
    } finally {
      setUploading(false)
    }
  }
  return <form className="admin-form" onSubmit={(event) => {
    event.preventDefault()
    if (uploading) return
    const sizes = (entries) => entries.map((entry) => ({ size: entry.size.trim(), stock: Number(entry.stock) }))
    onSave({ ...form, name: form.name.trim(), price: Number(form.price), stock: Number(form.stock),
      sizes: sizes(form.sizes), variants: form.variants.map((variant) => ({
        ...variant, color: variant.color.trim(), stock: Number(variant.stock), sizes: sizes(variant.sizes),
      })) })
  }}>
    <label>Product name<input autoFocus required value={form.name} onChange={(event) => update('name', event.target.value)} /></label>
    <label>Brand<input maxLength={100} placeholder="e.g. THEGENTS" value={form.brand || ''} onChange={(event) => update('brand', event.target.value)} /></label>
    <label>SKU <span className="admin-muted">Optional</span><input maxLength={80} value={form.sku || ''} onChange={(event) => update('sku', event.target.value)} /></label>
    <label>Description <span className="admin-muted">Optional</span><textarea maxLength={3000} rows={3} value={form.description || ''} onChange={(event) => update('description', event.target.value)} /></label>
    <label>Category<select value={form.category} onChange={(event) => update('category', event.target.value)}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
    <div className="admin-form-row">
      <label>Price (NGN)<input required type="number" min="0" step="0.01" value={form.price} onChange={(event) => update('price', event.target.value)} /></label>
      {!form.variants.length && !form.sizes.length && <label>Stock<input required type="number" min="0" step="1" value={form.stock} onChange={(event) => update('stock', event.target.value)} /></label>}
    </div>
    <label>Upload product image<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={selectImage} /></label>
    <small className="admin-muted" role="status">{uploading ? 'Uploading image…' : 'JPEG, PNG or WebP, up to 5 MB.'}</small>
    {imageError && <p role="alert" className="admin-image-error">{imageError}</p>}
    {form.image && <div className="admin-image-preview">{/^(https:\/\/|\/api\/images\/)/i.test(form.image) && <img src={form.image} alt="Product preview" />}
      <button type="button" className="admin-secondary" disabled={uploading} onClick={() => update('image', '')}>Remove image</button></div>}
    <label>Or use an image URL <span className="admin-muted">Optional</span><input type="url" disabled={uploading}
      placeholder="https://..." value={form.image?.startsWith('/api/images/') ? '' : form.image || ''}
      onChange={(event) => update('image', event.target.value)} /></label>
    {!form.variants.length && <SizeFields sizes={form.sizes} onChange={(sizes) => update('sizes', sizes)} />}
    <div className="admin-field-heading"><b>Color options</b><button type="button" className="admin-secondary" disabled={uploading || form.variants.length >= 20} onClick={addColor}><Plus size={15} /> Add color</button></div>
    {form.variants.map((variant, index) => <fieldset className="admin-variant" key={variant.id || index}>
      <legend>Color {index + 1}</legend>
      <label>Color name<input required maxLength={60} value={variant.color} placeholder="e.g. Navy" onChange={(event) => updateVariant(index, 'color', event.target.value)} /></label>
      <div className="admin-form-row"><label>Swatch color<input type="color" value={variant.hex} onChange={(event) => updateVariant(index, 'hex', event.target.value)} /></label>
        {!variant.sizes.length && <label>Stock<input required type="number" min="0" max="1000000" step="1" value={variant.stock} onChange={(event) => updateVariant(index, 'stock', event.target.value)} /></label>}</div>
      <label>Color image<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={(event) => selectImage(event, index)} /></label>
      {variant.image && <div className="admin-image-preview"><img src={variant.image} alt={`${variant.color || 'Color'} preview`} />
        <button type="button" className="admin-secondary" disabled={uploading} onClick={() => updateVariant(index, 'image', '')}>Remove image</button></div>}
      <label>Image URL <span className="admin-muted">Optional</span><input type="url" disabled={uploading} placeholder="https://..."
        value={variant.image?.startsWith('/api/images/') ? '' : variant.image || ''} onChange={(event) => updateVariant(index, 'image', event.target.value)} /></label>
      <SizeFields sizes={variant.sizes || []} onChange={(sizes) => updateVariant(index, 'sizes', sizes)} />
      <button type="button" className="admin-secondary" disabled={uploading} onClick={() => removeColor(index)}>Remove color</button>
    </fieldset>)}
    <div className="admin-modal-actions"><button type="button" className="admin-secondary" onClick={onClose}>Cancel</button><button className="admin-primary" disabled={uploading}>Save product</button></div>
  </form>
}

function AdminWorkspace({ logout }) {
  const [data, setData] = useState({ products: [], customers: [], orders: [], counts: {} })
  const [page, setPage] = useState(pageFromHash)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('All')
  const [modal, setModal] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const refresh = useCallback(async () => {
    try {
      const result = await api('/admin/data')
      setData(result)
      setError('')
    } catch (failure) {
      setError(failure.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const previous = document.title
    document.title = 'THEGENTS Studio'
    return () => { document.title = previous }
  }, [])

  useEffect(() => {
    let active = true
    api('/admin/data').then((result) => { if (active) { setData(result); setError('') } })
      .catch((failure) => { if (active) setError(failure.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const navigate = () => {
      setPage(pageFromHash())
      setSearch('')
      setFilter('All')
      setMenuOpen(false)
      setModal(null)
    }
    const escape = (event) => { if (event.key === 'Escape') { setModal(null); setMenuOpen(false) } }
    window.addEventListener('hashchange', navigate)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('keydown', escape)
    }
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const customers = useMemo(() => Object.fromEntries(data.customers.map((customer) => [customer.id, customer])), [data.customers])
  const revenue = data.valueStats?.total || 0
  const orderValueCount = data.valueStats?.count || 0
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date()
    date.setUTCDate(date.getUTCDate() - (6 - index))
    const key = dayKey(date)
    return {
      key,
      label: new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(date),
      total: data.dailyValues?.[key] || 0,
    }
  })
  const maxDay = Math.max(1, ...days.map((day) => day.total))
  const matches = (...values) => values.join(' ').toLowerCase().includes(search.trim().toLowerCase())
  const visibleProducts = data.products.filter((product) => matches(product.name, product.category) && (filter === 'All' || product.category === filter))
  const visibleOrders = data.orders.filter((order) => matches(order.id, customers[order.customerId]?.name || order.customerName, order.status) && (filter === 'All' || order.status === filter))
  const purchases = data.orders.filter((order) => matches(order.id, customers[order.customerId]?.name || order.customerName, order.payment))
  const visibleCustomers = data.customers.filter((customer) => matches(customer.name, customer.email, customer.id))

  const mutate = async (action, success) => {
    try {
      await action()
      setModal(null)
      setNotice(success)
      await refresh()
    } catch (failure) {
      setError(failure.message)
    }
  }
  const saveProduct = (product) => {
    if (!product.name) return
    const editing = modal?.product
    mutate(() => api(editing ? `/admin/products/${editing.id}` : '/admin/products', {
      method: editing ? 'PATCH' : 'POST',
      body: { name: product.name, brand: product.brand || '', description: product.description || '', sku: product.sku || '',
        category: product.category, price: product.price, stock: product.stock, image: product.image || '', badge: product.badge || '',
        sizes: product.sizes, variants: product.variants },
    }), editing ? 'Product updated' : 'Product added')
  }
  const removeProduct = (product) => {
    mutate(() => api(`/admin/products/${product.id}`, { method: 'DELETE' }), 'Product removed')
  }
  const updateStatus = (id, status) => {
    mutate(() => api(`/admin/orders/${id}`, { method: 'PATCH', body: { status } }), 'Order status updated')
  }
  const confirmTransfer = (id) => {
    if (!window.confirm('Have you checked your OPay transaction history and received the full amount for this order?')) return
    mutate(() => api(`/admin/orders/${id}/confirm-transfer`, { method: 'POST', body: { confirmed: true } }), 'Transfer confirmation recorded')
  }
  const rejectTransfer = (id) => {
    if (!window.confirm('Reject this pending transfer and cancel the order?')) return
    mutate(() => api(`/admin/orders/${id}/reject-transfer`, { method: 'POST', body: {} }), 'Transfer rejected')
  }
  const selectedOrder = modal?.type === 'order' ? data.orders.find((order) => order.id === modal.id) : null

  const orderTable = (orders, purchaseView = false) => <div className="admin-table-wrap"><table className="admin-table">
    <thead><tr><th>Order</th><th>Customer</th><th>Date</th><th>{purchaseView ? 'Payment' : 'Status'}</th><th className="admin-right">Total</th><th><span className="admin-sr">Details</span></th></tr></thead>
    <tbody>{orders.map((order) => <tr key={order.id}>
      <td className="admin-strong">{order.id}</td><td>{customers[order.customerId]?.name || order.customerName}</td>
      <td className="admin-muted">{dateLabel(order.createdAt)}</td><td><Status value={purchaseView ? order.paymentState : order.status} /></td>
      <td className="admin-right admin-strong">{money(order.total)}</td>
      <td><button className="admin-icon" aria-label={`View order ${order.id}`} onClick={() => setModal({ type: 'order', id: order.id })}><ArrowRight size={17} /></button></td>
    </tr>)}</tbody>
  </table>{!orders.length && <p className="admin-empty">No matching orders.</p>}</div>

  return <div className="admin-app">
    <aside className={`admin-sidebar ${menuOpen ? 'is-open' : ''}`}>
      <a className="admin-brand" href="/">THEGENTS <span>STUDIO</span></a>
      <div className="admin-nav-label">Workspace</div>
      <nav aria-label="Admin navigation">{pages.map(({ id, label, icon: Icon }) => <a key={id} href={`#${id}`} className={page === id ? 'active' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => setMenuOpen(false)}><Icon size={19} />{label}</a>)}</nav>
      <div className="admin-sidebar-bottom"><a href="/"><ArrowLeft size={17} /> Storefront</a><button onClick={() => logout().then(() => window.location.reload()).catch((failure) => setError(failure.message))}>Sign out</button></div>
    </aside>
    {menuOpen && <button className="admin-nav-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
    <main className="admin-main">
      <div className="admin-topbar"><button className="admin-icon admin-menu-toggle" aria-label="Open navigation" onClick={() => setMenuOpen(true)}><Menu size={21} /></button><span>Store management</span><span className="admin-demo"><i /> Admin workspace</span></div>
      <div className="admin-content">
        <div className="admin-title"><div><p className="admin-kicker">THEGENTS / Studio</p><h1>{pages.find((item) => item.id === page)?.label}</h1>
          <p className="admin-subtitle">{{ overview: 'A snapshot of your store activity.', products: 'Manage your product catalog.', purchases: 'Review payment records.', customers: 'Browse registered accounts.', orders: 'Track and update order progress.' }[page]}</p></div>
          {page === 'products' && <button className="admin-primary" onClick={() => setModal({ type: 'product' })}><Plus size={18} /> Add product</button>}
        </div>
        {error && <p role="alert">{error} <button className="admin-secondary" onClick={refresh}>Refresh</button></p>}
        {loading && <p role="status">Loading store data…</p>}
        {!loading && page === 'overview' && <>
          <div className="admin-stats">
            {[
              ['Paid order value', money(revenue), 'Confirmed payments', BarChart3],
              ['Orders', String(data.counts?.orders ?? 0), 'All recorded orders', ShoppingBag],
              ['Customers', String(data.counts?.customers ?? 0), 'Registered accounts', Users],
              ['Average paid order', money(orderValueCount ? revenue / orderValueCount : 0), 'Confirmed payments', CreditCard],
            ].map(([label, value, hint, Icon]) => <div className="admin-stat" key={label}><div className="admin-stat-label">{label}<Icon size={19} /></div><strong>{value}</strong><small>{hint}</small></div>)}
          </div>
          <section className="admin-card">
            <div className="admin-card-heading"><div><h2>Order overview</h2><p>Paid order value over the last 7 days</p></div><span className="admin-chip">Last 7 days</span></div>
            <div className="admin-chart" role="img" aria-label={days.map((day) => `${day.label}: ${money(day.total)}`).join(', ')}>
              {days.map((day) => <div className="admin-chart-column" key={day.key}><span>{money(day.total).replace('.00', '')}</span><div className="admin-bar-track"><div style={{ height: `${day.total / maxDay * 100}%` }} /></div><b>{day.label}</b></div>)}
            </div>
          </section>
          <section className="admin-card"><div className="admin-card-heading"><div><h2>Recent orders</h2><p>Latest store activity</p></div><a className="admin-text-link" href="#orders">View orders <ArrowRight size={16} /></a></div>{orderTable(data.orders.slice(0, 5))}</section>
        </>}
        {!loading && page !== 'overview' && <section className="admin-card">
          <p className="admin-list-note">Showing up to the 1,000 most recent records per view.</p>
          <div className="admin-toolbar"><label className="admin-search"><Search size={18} /><input aria-label="Search this view" placeholder="Search…" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            {(page === 'products' || page === 'orders') && <select aria-label="Filter results" value={filter} onChange={(event) => setFilter(event.target.value)}>{['All', ...(page === 'products' ? categories : orderStatuses)].map((value) => <option key={value}>{value}</option>)}</select>}
          </div>
          {page === 'products' && <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Actions</th></tr></thead><tbody>
            {visibleProducts.map((product) => <tr key={product.id}><td><div className="admin-product-name">{product.image ? <img src={product.image} alt="" /> : <span><Package size={19} /></span>}<b>{product.name}</b></div></td>
              <td>{product.category}</td><td>{money(product.price)}</td><td>{product.stock}</td><td><div className="admin-row-actions">
                <button className="admin-icon" aria-label={`Edit ${product.name}`} onClick={() => setModal({ type: 'product', product })}><Pencil size={16} /></button>
                <button className="admin-icon" aria-label={`Remove ${product.name}`} onClick={() => setModal({ type: 'remove', product })}><Trash2 size={16} /></button>
              </div></td></tr>)}</tbody></table>{!visibleProducts.length && <p className="admin-empty">No matching products.</p>}</div>}
          {page === 'orders' && orderTable(visibleOrders)}
          {page === 'purchases' && orderTable(purchases, true)}
          {page === 'customers' && <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Customer</th><th>Email</th><th>Created</th><th>Orders</th></tr></thead><tbody>
            {visibleCustomers.map((customer) => <tr key={customer.id}><td className="admin-strong">{customer.name}<small className="admin-customer-id">{customer.id}</small></td><td>{customer.email}</td><td>{dateLabel(customer.createdAt)}</td><td>{data.orders.filter((order) => order.customerId === customer.id).length}</td></tr>)}
          </tbody></table>{!visibleCustomers.length && <p className="admin-empty">No matching customers.</p>}</div>}
        </section>}
      </div>
    </main>
    {notice && <div className="admin-toast" role="status">{notice}</div>}
    {modal && <div className="admin-overlay" onClick={() => setModal(null)}><section className="admin-modal" role="dialog" aria-modal="true" aria-label="Dashboard dialog" onClick={(event) => event.stopPropagation()}>
      <div className="admin-modal-heading"><h2>{modal.type === 'product' ? modal.product ? 'Edit product' : 'Add product' : modal.type === 'remove' ? 'Remove product' : `Order ${selectedOrder?.id || ''}`}</h2><button className="admin-icon" aria-label="Close dialog" onClick={() => setModal(null)}><X size={20} /></button></div>
      {error && <p role="alert">{error}</p>}
      {modal.type === 'product' && <ProductForm key={modal.product?.id || 'new'} product={modal.product} onSave={saveProduct} onClose={() => setModal(null)} />}
      {modal.type === 'remove' && <><p>Remove {modal.product.name} from the catalog?</p><div className="admin-modal-actions"><button className="admin-secondary" onClick={() => setModal(null)}>Cancel</button><button className="admin-danger" onClick={() => removeProduct(modal.product)}>Remove</button></div></>}
      {selectedOrder && <div className="admin-order-detail"><p><b>Customer</b> {customers[selectedOrder.customerId]?.name || selectedOrder.customerName}</p><p><b>Date</b> {dateLabel(selectedOrder.createdAt)}</p><p><b>Payment</b> <Status value={selectedOrder.payment} /></p>
          <div className="admin-detail-items">{selectedOrder.items.map((item, index) => <div key={`${item.productId}-${index}`}><span>{item.name}{item.color ? ` · ${item.color}` : ''}{item.size ? ` · ${item.size}` : ''} × {item.quantity}</span><b>{money(item.price * item.quantity)}</b></div>)}</div>
        <p><b>Payment state</b> {selectedOrder.paymentState}</p>
        {selectedOrder.sender && <div className="admin-order-detail">
          <p><b>Sender name</b> {selectedOrder.sender.name}</p>
          <p><b>Sender phone</b> {selectedOrder.sender.phone}</p>
          <p><b>Sender account</b> {selectedOrder.sender.accountNumber}</p>
          {selectedOrder.sender.transferReference && <p><b>Transfer reference</b> {selectedOrder.sender.transferReference}</p>}
        </div>}
        {selectedOrder.shipping?.address && <p><b>Delivery</b> {[selectedOrder.shipping.address, selectedOrder.shipping.city,
          selectedOrder.shipping.state, selectedOrder.shipping.country, selectedOrder.shipping.phone].join(', ')}</p>}
        <p><b>Total</b> {money(selectedOrder.total)}</p>
        {selectedOrder.payment === 'OPay' && ['Pending', 'Review'].includes(selectedOrder.paymentState) && <>
          <p>Check your OPay transaction history for the full amount before confirming.</p>
          <button className="admin-primary" onClick={() => confirmTransfer(selectedOrder.id)}>
            {selectedOrder.paymentState === 'Review' ? 'Retry stock confirmation' : 'Confirm received transfer'}
          </button>
          {selectedOrder.paymentState === 'Pending' && <button className="admin-secondary" onClick={() => rejectTransfer(selectedOrder.id)}>Reject transfer</button>}
        </>}
        <label>Order status<select disabled={selectedOrder.paymentState !== 'Paid'} value={selectedOrder.status} onChange={(event) => updateStatus(selectedOrder.id, event.target.value)}>{orderStatuses.map((status) => <option key={status}>{status}</option>)}</select></label>
        {selectedOrder.paymentState === 'Paid' && <small>Changing status does not issue a refund or restock items.</small>}
      </div>}
    </section></div>}
  </div>
}

function Admin() {
  const { user, setUser, checking, logout } = useSession()
  if (checking) return <div className="admin-app"><p>Loading account…</p></div>
  if (user?.role === 'admin') return <AdminWorkspace logout={logout} />
  if (user) return <div className="admin-app admin-gate"><h1>Admin access required</h1><p>This account does not have admin access.</p>
    <button className="admin-primary" onClick={() => logout().then(() => window.location.reload())}>Sign out</button><a href="/">Return to storefront</a></div>
  return <div className="admin-app"><AccountPanel user={user} setUser={setUser} logout={logout} adminOnly onClose={() => { window.location.href = '/' }} /></div>
}

export default Admin
