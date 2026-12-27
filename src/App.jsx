import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  Heart,
  Menu,
  Search,
  ShoppingBag,
  User,
  X,
} from 'lucide-react'
import AccountPanel from './AccountPanel.jsx'
import { currency, useSession } from './api.js'
import { selectProduct } from './productOptions.js'
import './App.css'

const formatPrice = currency

function readStored(key) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) || '[]')
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

function ProductOptions({ product, selected, setOptions }) {
  const variant = product.variants?.find((entry) => entry.id === selected.variantId)
  const sizes = (variant ? variant.sizes : product.sizes) || []
  return <>
    {Boolean(product.variants?.length) && <div className="product-options">
      <span>Color · {selected.color}</span>
      <div className="color-swatches">{product.variants.map((entry) => <button key={entry.id}
        className={selected.variantId === entry.id ? 'selected' : ''} style={{ backgroundColor: entry.hex }}
        aria-label={entry.color} aria-pressed={selected.variantId === entry.id}
        onClick={() => setOptions((current) => ({ ...current, [product.id]: { variantId: entry.id } }))} />)}</div>
    </div>}
    {Boolean(sizes.length) && <div className="product-options"><span>Size · {selected.size}</span>
      <div className="size-options">{sizes.map((entry) => <button key={entry.size} disabled={!entry.stock}
        aria-pressed={selected.size === entry.size} onClick={() => setOptions((current) => ({
          ...current, [product.id]: { variantId: selected.variantId, size: entry.size },
        }))}>{entry.size}</button>)}</div>
    </div>}
  </>
}

function App() {
  const [products, setProducts] = useState([])
  const { user, setUser, logout, checking } = useSession()
  const [productError, setProductError] = useState('')
  const [reload, setReload] = useState(0)
  const [category, setCategory] = useState('All')
  const [query, setQuery] = useState('')
  const [cart, setCart] = useState(() => readStored('thegents-cart'))
  const completeOrder = useCallback(() => setCart([]), [])
  const [panel, setPanel] = useState(null)
  const [detailId, setDetailId] = useState(null)
  const [demoMode, setDemoMode] = useState(null)
  const [paymentReference, setPaymentReference] = useState(() => new URLSearchParams(window.location.search).get('payment'))
  const [menuOpen, setMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [liked, setLiked] = useState(() => readStored('thegents-saved'))
  const [loading, setLoading] = useState(true)
  const [addedId, setAddedId] = useState(null)
  const [options, setOptions] = useState({})
  const [email, setEmail] = useState('')
  const [newsletterStatus, setNewsletterStatus] = useState('')
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0)
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0)
  const activeAccountMode = paymentReference && !checking ? (user ? 'payment' : 'account') : demoMode
  const detailProduct = products.find((product) => product.id === detailId)
  const detailSelection = detailProduct && selectProduct(detailProduct, options[detailProduct.id])
  const openProduct = (id) => {
    setDetailId(id)
    setPanel('product')
  }

  useEffect(() => {
    try {
      window.localStorage.setItem('thegents-cart', JSON.stringify(cart))
      window.localStorage.setItem('thegents-saved', JSON.stringify(liked))
    } catch {
      // Shopping remains available when browser storage is disabled.
    }
  }, [cart, liked])

  useEffect(() => {
    const close = (event) => {
      if (event.key === 'Escape') {
        setPanel(null)
        setMenuOpen(false)
        setSearchOpen(false)
      }
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const loadProducts = async () => {
      try {
        const response = await fetch('/api/products', { signal: controller.signal })
        if (!response.ok) throw new Error('The catalog is temporarily unavailable.')
        const catalog = await response.json()
        if (!Array.isArray(catalog)) throw new Error('The catalog is temporarily unavailable.')
        setProducts(catalog)
        setCart((current) => current.flatMap((item) => {
          const product = catalog.find((entry) => String(entry.id) === String(item.id))
          const selected = product && selectProduct(product, item, true)
          return selected && Number.isInteger(item.quantity) && item.quantity > 0
            ? [{ ...selected, quantity: Math.min(99, selected.stock ?? 0, item.quantity) }].filter((entry) => entry.quantity > 0) : []
        }))
      } catch (error) {
        if (error.name !== 'AbortError') setProductError(error.message)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    loadProducts()
    return () => controller.abort()
  }, [reload])

  useEffect(() => {
    if (!('IntersectionObserver' in window)) {
      document.querySelectorAll('.reveal').forEach((element) => element.classList.add('is-visible'))
      return
    }
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (entry.isIntersecting) entry.target.classList.add('is-visible')
        }),
      { threshold: 0.16 },
    )
    document.querySelectorAll('.reveal').forEach((element) => observer.observe(element))
    return () => observer.disconnect()
  }, [loading])

  const filtered = useMemo(
    () =>
      products.filter((product) => {
        const matchesCategory = category === 'All' || product.category === category
        const matchesQuery = `${product.name} ${product.category} ${product.brand || ''} ${product.sku || ''}`.toLowerCase().includes(query.trim().toLowerCase())
        return matchesCategory && matchesQuery
      }),
    [category, query, products],
  )

  const addToCart = (product) => {
    if (!product.stock) return
    setAddedId(product.cartKey)
    setCart((current) => {
      const existing = current.find((item) => item.cartKey === product.cartKey)
      return existing
        ? current.map((item) => item.cartKey === product.cartKey ? { ...item, quantity: Math.min(99, product.stock, item.quantity + 1) } : item)
        : [...current, { ...product, quantity: 1 }]
    })
    window.setTimeout(() => setAddedId(null), 1100)
  }

  const changeQuantity = (id, amount) => {
    setCart((current) => current
      .map((item) => item.cartKey === id ? { ...item, quantity: Math.min(99, item.stock, item.quantity + amount) } : item)
      .filter((item) => item.quantity > 0))
  }

  const shopCategory = (name) => {
    setCategory(name)
    setQuery('')
    setMenuOpen(false)
    setSearchOpen(false)
    document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' })
  }

  const subscribe = async (event) => {
    event.preventDefault()
    setNewsletterStatus('Subscribing…')
    try {
      const response = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      if (!response.ok) throw new Error('Subscription unavailable')
      setNewsletterStatus('You’re subscribed.')
      setEmail('')
    } catch {
      setNewsletterStatus('Subscription is unavailable. Please try again later.')
    }
  }

  const toggleLike = (id) => {
    setLiked((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    )
  }

  return (
    <div className="app">
      <div className="urgency">
        <span>Modern menswear, shoes and bags</span>
        <strong>The essentials edit</strong>
      </div>

      <header className="header">
        <button className="icon-button menu-button" onClick={() => setMenuOpen(true)} aria-label="Open menu">
          <Menu size={21} />
        </button>
        <a className="brand" href="#top" aria-label="THEGENTS home">THEGENTS</a>
        <nav aria-label="Primary navigation">
          {['New arrivals', 'Shoes', 'Clothing', 'Bags'].map((name) => (
            <a key={name} href="#shop" onClick={(event) => { event.preventDefault(); shopCategory(name === 'New arrivals' ? 'All' : name) }}>{name}</a>
          ))}
        </nav>
        <div className="header-actions">
          <button className="icon-button" onClick={() => { if (searchOpen) setQuery(''); setSearchOpen(!searchOpen) }} aria-label="Search">
            {searchOpen ? <X size={20} /> : <Search size={20} />}
          </button>
          <button className="icon-button" onClick={() => setPanel('saved')} aria-label="Saved items"><Heart size={20} /></button>
          <button className="icon-button" disabled={checking} onClick={() => setDemoMode('account')} aria-label="Account"><User size={20} /></button>
        </div>
      </header>

      {searchOpen && (
        <div className="search-panel">
          <Search size={19} />
          <input autoFocus aria-label="Search products" value={query} onChange={(event) => { setQuery(event.target.value); setCategory('All') }} onKeyDown={(event) => { if (event.key === 'Enter') document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' }) }} placeholder="Search THEGENTS" />
          {query && <button onClick={() => setQuery('')} aria-label="Clear search"><X size={18} /></button>}
        </div>
      )}

      <main id="top">
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">The essentials / 01</p>
            <h1>Built for where<br />the day goes.</h1>
            <p className="hero-note">Modern essentials, considered in every detail.</p>
            <a className="text-link" href="#shop">Explore the collection <ArrowRight size={18} /></a>
          </div>
          <div className="hero-image">
            <img src="https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=1600&q=90" alt="Curated menswear collection" />
            <div className="hero-caption"><span>01</span><p>Quiet utility.<br />Strong character.</p></div>
          </div>
        </section>

        <section className="categories reveal" aria-label="Shop categories">
          {[
            ['Shoes', 'https://images.unsplash.com/photo-1549298916-b41d501d3772?auto=format&fit=crop&w=900&q=85'],
            ['Clothing', 'https://images.unsplash.com/photo-1523398002811-999ca8dec234?auto=format&fit=crop&w=900&q=85'],
            ['Bags', 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=900&q=85'],
          ].map(([name, image]) => (
            <button key={name} onClick={() => shopCategory(name)}>
              <img src={image} alt="" />
              <span>{name}<ArrowRight size={18} /></span>
            </button>
          ))}
        </section>

        <section className="shop" id="shop">
          <div className="section-heading reveal">
            <div>
              <p className="eyebrow">The edit</p>
              <h2>New arrivals</h2>
            </div>
            <div className="filters" aria-label="Filter products">
              {['All', 'Shoes', 'Clothing', 'Bags'].map((item) => (
                <button className={category === item ? 'active' : ''} aria-pressed={category === item} key={item} onClick={() => setCategory(item)}>{item}</button>
              ))}
            </div>
          </div>

          {query && <p role="status">Results for “{query}” <button className="plain-action" onClick={() => setQuery('')}>Clear search</button></p>}

          {productError ? <p role="alert">{productError} <button className="plain-action" onClick={() => { setProductError(''); setLoading(true); setReload((value) => value + 1) }}>Retry</button></p> : loading ? (
            <div className="product-grid">
              {[0, 1, 2, 3].map((item) => <div className="skeleton-card" key={item}><div /><span /><span /></div>)}
            </div>
          ) : (
            <div className="product-grid">
              {filtered.map((product) => {
                const selected = selectProduct(product, options[product.id])
                return <article className="product-card" id={`product-${product.id}`} key={product.id}>
                  <div className="product-image">
                    {product.badge && <span className="badge">{product.badge}</span>}
                    <button className={`heart ${liked.includes(product.id) ? 'liked' : ''}`} onClick={() => toggleLike(product.id)} aria-label={`Save ${product.name}`} aria-pressed={liked.includes(product.id)}>
                      <Heart size={20} fill={liked.includes(product.id) ? 'currentColor' : 'none'} />
                    </button>
                    <button className="product-open" onClick={() => openProduct(product.id)} aria-label={`View ${product.name} details`}>
                      {selected.image ? <img src={selected.image} alt="" loading="lazy" /> : <span>View product</span>}
                    </button>
                    <button disabled={!selected.stock} className={`gooey-add ${addedId === selected.cartKey ? 'success' : ''}`} onClick={() => addToCart(selected)} aria-label={`Add ${product.name} to bag`}>
                      <span>{addedId === selected.cartKey ? <Check size={19} /> : '+'}</span>
                      <b>{addedId === selected.cartKey ? 'Added' : 'Add to bag'}</b>
                    </button>
                  </div>
                  <div className="product-meta">
                    <div><h3><button className="product-title" onClick={() => openProduct(product.id)}>{product.name}</button></h3><p>{product.brand || product.category}{!selected.stock ? ' · Out of stock' : ''}</p></div>
                    <strong>{formatPrice(product.price)}</strong>
                  </div>
                  <ProductOptions product={product} selected={selected} setOptions={setOptions} />
                  {(product.description || product.sku) && <details className="product-description"><summary>Details</summary>
                    {product.description && <p>{product.description}</p>}{product.sku && <p>SKU {product.sku}</p>}</details>}
                </article>
              })}
              {!filtered.length && <p>{products.length ? 'No pieces match your search. Try another category or search term.' : 'The collection is coming soon.'}</p>}
            </div>
          )}
        </section>

        <section className="manifesto reveal">
          <p className="quote-mark">“</p>
          <blockquote>We make fewer things, and make them worth keeping.</blockquote>
          <p>Purposeful materials. Precise construction. Designed for motion.</p>
        </section>

        <section className="journal reveal">
          <div className="journal-image">
            <img src="https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=1400&q=85" alt="THEGENTS editorial campaign" />
          </div>
          <div className="journal-copy">
            <p className="eyebrow">The journal / 07</p>
            <h2>The art of<br />travelling light</h2>
            <p>A study in adaptable uniforms, compact packing and dressing for the unexpected.</p>
            <button className="text-link" onClick={() => setPanel('journal')}>Read the story <ArrowRight size={18} /></button>
          </div>
        </section>
      </main>

      <footer>
        <div className="footer-brand">THEGENTS</div>
        <div><b>Shop</b>{['New arrivals', 'Shoes', 'Clothing', 'Bags'].map((name) => <a key={name} href="#shop" onClick={(event) => { event.preventDefault(); shopCategory(name === 'New arrivals' ? 'All' : name) }}>{name}</a>)}</div>
        <div><b>Help</b>{['Delivery', 'Returns', 'Contact'].map((name) => <button className="footer-link" key={name} onClick={() => setPanel(name)}>{name}</button>)}</div>
        <div className="newsletter"><b>Notes from THEGENTS</b><p>New pieces and private releases, occasionally.</p><form onSubmit={subscribe}><input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email address" aria-label="Email address" /><button aria-label="Subscribe"><ArrowRight size={19} /></button></form><p role="status">{newsletterStatus}</p></div>
      </footer>

      <button className="floating-bag" onClick={() => setPanel('bag')} aria-label={`Shopping bag with ${cartCount} items`}>
        <ShoppingBag size={22} /><span>{cartCount}</span>
      </button>

      {menuOpen && <div className="mobile-menu open">
        <button className="icon-button" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={23} /></button>
        <nav>{['New arrivals', 'Shoes', 'Clothing', 'Bags'].map((name) => <a key={name} href="#shop" onClick={(event) => { event.preventDefault(); shopCategory(name === 'New arrivals' ? 'All' : name) }}>{name}</a>)}</nav>
      </div>}

      {panel && <div className={panel === 'product' ? 'panel-backdrop product-backdrop' : 'panel-backdrop'} onClick={() => setPanel(null)}>
        <section className={panel === 'product' ? 'side-panel product-detail-panel' : 'side-panel'} role="dialog" aria-modal="true" aria-label={panel === 'product' ? detailProduct?.name : panel} onClick={(event) => event.stopPropagation()}>
          <div className="panel-heading">
            <h2>{{ bag: 'Shopping bag', saved: 'Saved items', journal: 'The art of travelling light', product: detailProduct?.name }[panel] || panel}</h2>
            <button className="icon-button" autoFocus onClick={() => setPanel(null)} aria-label="Close panel"><X size={22} /></button>
          </div>
          {panel === 'product' && detailProduct && detailSelection && <div className="product-detail-body">
            {detailSelection.image && <img className="detail-image" src={detailSelection.image} alt={`${detailProduct.name}${detailSelection.color ? ` in ${detailSelection.color}` : ''}`} />}
            <div className="detail-info">
              <p>{detailProduct.brand || detailProduct.category}</p>
              <strong className="detail-price">{formatPrice(detailProduct.price)}</strong>
              {detailProduct.description && <p>{detailProduct.description}</p>}
              {detailProduct.sku && <p>SKU {detailProduct.sku}</p>}
              <ProductOptions product={detailProduct} selected={detailSelection} setOptions={setOptions} />
              <button className="panel-action" disabled={!detailSelection.stock} onClick={() => { addToCart(detailSelection); setPanel('bag') }}>
                {detailSelection.stock ? 'Add to bag' : 'Out of stock'}
              </button>
            </div>
          </div>}
          {panel === 'bag' && <>
            {cart.length ? cart.map((item) => <div className="panel-item" key={item.cartKey || item.id}>
              {item.image && <img src={item.image} alt="" />}<div><strong>{item.name}</strong>
                <p>{[item.color, item.size].filter(Boolean).join(' · ')}</p><p>{formatPrice(item.price)}</p>
                <div className="quantity"><button onClick={() => changeQuantity(item.cartKey, -1)} aria-label={`Decrease quantity of ${item.name}`}>−</button><span>{item.quantity}</span><button onClick={() => changeQuantity(item.cartKey, 1)} aria-label={`Increase quantity of ${item.name}`}>+</button></div>
              </div>
            </div>) : <p>Your bag is empty.</p>}
            {cart.length > 0 && <><div className="panel-total"><strong>Subtotal</strong><strong>{formatPrice(subtotal)}</strong></div>
              <button className="panel-action" onClick={() => { setPanel(null); setDemoMode('checkout') }}>Checkout</button></>}
            <button className="panel-action" onClick={() => { setPanel(null); shopCategory('All') }}>Continue shopping</button>
          </>}
          {panel === 'saved' && <>
            {products.filter((item) => liked.includes(item.id)).length ? products.filter((item) => liked.includes(item.id)).map((item) => <div className="panel-item" key={item.id}>
                {item.image && <img src={item.image} alt="" />}<div><strong>{item.name}</strong><p>{formatPrice(item.price)}</p><button className="plain-action" onClick={() => {
                  setPanel(null); shopCategory(item.category)
                  document.getElementById(`product-${item.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                }}>Choose options</button> · <button className="plain-action" onClick={() => toggleLike(item.id)}>Remove</button></div>
            </div>) : <p>No saved pieces yet.</p>}
          </>}
          {panel === 'journal' && <div className="panel-copy"><p>Travelling light starts with pieces that work together. Choose a versatile outer layer, comfortable shoes and a carryall that fits your day.</p><p>Keep the palette simple and leave room to move. A considered wardrobe makes the unexpected easier to meet.</p></div>}
          {panel === 'Delivery' && <p>{import.meta.env.VITE_DELIVERY_INFO || 'Delivery options are arranged when your order request is reviewed.'}</p>}
          {panel === 'Returns' && <p>{import.meta.env.VITE_RETURNS_INFO || 'Please contact the store for returns information before placing an order.'}</p>}
          {panel === 'Contact' && <p>{import.meta.env.VITE_SUPPORT_EMAIL
            ? <a className="plain-action" href={`mailto:${import.meta.env.VITE_SUPPORT_EMAIL}`}>{import.meta.env.VITE_SUPPORT_EMAIL}</a>
            : 'Customer support details will be available when the store launches.'}</p>}
        </section>
      </div>}
      {activeAccountMode && <AccountPanel key={activeAccountMode} initialMode={activeAccountMode} paymentReference={paymentReference} user={user} setUser={setUser} logout={logout} cart={cart} onClose={() => {
        setDemoMode(null)
        if (paymentReference) {
          setPaymentReference(null)
          const url = new URL(window.location.href)
          url.searchParams.delete('payment')
          window.history.replaceState({}, '', url)
        }
      }} onComplete={completeOrder} />}
    </div>
  )
}

export default App
