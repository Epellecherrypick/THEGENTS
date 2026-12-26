import 'dotenv/config'
import mongoose from 'mongoose'

if (!process.env.MONGODB_URI) {
  console.error('Set MONGODB_URI before checking indexes.')
  process.exit(1)
}

const indexes = [
  { collection: 'users', fields: ['email'] },
  { collection: 'sessions', fields: ['tokenHash'] },
  { collection: 'orders', fields: ['userId', 'checkoutKey'] },
  { collection: 'subscribers', fields: ['email'] },
]

try {
  await mongoose.connect(process.env.MONGODB_URI, {
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 5000,
    ...(process.env.MONGODB_DB_NAME ? { dbName: process.env.MONGODB_DB_NAME } : {}),
  })
  for (const { collection, fields } of indexes) {
    const key = Object.fromEntries(fields.map((field) => [field, { $ifNull: [`$${field}`, null] }]))
    const [result] = await mongoose.connection.db.collection(collection).aggregate([
      { $group: { _id: key, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $group: { _id: null, groups: { $sum: 1 }, documents: { $sum: '$count' } } },
    ], { allowDiskUse: true }).toArray()
    console.log(`${collection} (${fields.join(', ')}): ${result?.groups || 0} duplicate groups, ${result?.documents || 0} affected documents`)
  }
} catch (error) {
  console.error('Index check failed:', error.name)
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
