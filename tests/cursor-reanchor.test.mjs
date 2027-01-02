import test from 'node:test'
import assert from 'node:assert/strict'
import {OneEuroCursor} from '../web/one-euro.mjs'

test('tracking resumes without velocity or jitter from before a frame gap', () => {
  const moving = new OneEuroCursor()
  moving.anchor({x:.1, y:.9}, 0)
  for (const [i, x] of [.5, .8, .79, .8, .79].entries()) {
    moving.follow({x, y:1-x}, (i+1)*20)
  }

  const start = {x:.35, y:.6}
  const fresh = new OneEuroCursor()
  fresh.anchor(start, 331)
  moving.follow(start, 331)
  assert.deepEqual(moving.point(), start)

  for (const [i, x] of [.353, .37, .4, .44].entries()) {
    const goal = {x, y:.6}
    for (const cursor of [moving, fresh]) cursor.follow(goal, 351+i*20)
    assert.deepEqual(moving.point(), fresh.point())
  }
  assert.ok(moving.point().x > start.x)
})
