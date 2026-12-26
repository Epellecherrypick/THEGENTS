import test from 'node:test'
import assert from 'node:assert/strict'
import { describeStartupError } from '../api/startup-errors.js'

test('startup diagnostics distinguish authentication, permissions and connectivity', () => {
  const secret = 'mongodb+srv://user:secret@example.test'
  assert.match(describeStartupError({ code: 18, message: secret }, 'MongoDB connection'), /authentication failed/)
  assert.match(describeStartupError({ code: 13, message: secret }, 'MongoDB index initialization'), /denied access/)
  assert.match(describeStartupError({ code: 11000, message: secret }, 'MongoDB index initialization (users)'), /Duplicate data conflicts/)
  assert.match(describeStartupError({ name: 'MongoServerSelectionError', message: secret }, 'MongoDB connection'), /Could not reach/)
  assert.equal(describeStartupError({ name: 'MongoServerError', message: secret, code: 8000 }, 'Admin bootstrap').includes(secret), false)
  assert.equal(describeStartupError({ message: 'Invalid admin bootstrap configuration.' }, 'Admin bootstrap'), 'Invalid admin bootstrap configuration.')
})
