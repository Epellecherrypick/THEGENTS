import 'dotenv/config'
import mongoose from 'mongoose'
import { Product } from '../api/models.js'
import { defaultProducts } from '../src/catalog.js'

if (!process.env.MONGODB_URI) {
  console.error('Set MONGODB_URI before seeding.')
  process.exit(1)
}

try {
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
    ...(process.env.MONGODB_DB_NAME ? { dbName: process.env.MONGODB_DB_NAME } : {}),
  })
  if (await Product.exists({})) {
    console.log('Catalog already contains products. Nothing was changed.')
  } else {
    await Product.insertMany(defaultProducts.map(({ name, category, price, image, badge }) => ({ name, category, price, image, badge, stock: 10 })))
    console.log('Inserted sample products with stock of 10. Replace them before launch.')
  }
} catch (error) {
  console.error('Catalog seed failed:', error.name)
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
