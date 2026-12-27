import { currency } from './api.js'

export const orderStatuses = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled']
export const categories = ['Shoes', 'Clothing', 'Bags']
export const money = currency
export const dateLabel = (date) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(date))
export const dayKey = (date) => new Date(date).toISOString().slice(0, 10)
