import { expect, test, type Page } from '@playwright/test'
import { OrthographicCamera, Vector3 } from 'three'
import { viewPosition, viewTarget, viewZoom } from '../src/scene/view'

const expected = [
  { button: '0,3 мм', x: -0.110, readings: [70.30, 99.42, 121.77] },
  { button: '0,4 мм', x: 0, readings: [52.73, 74.57, 91.33] },
  { button: '0,5 мм', x: 0.110, readings: [42.18, 59.65, 73.06] },
]
const rack = [[0.249, 0.019, 0.036], [0.311, 0.027, 0.036], [0.373, 0.034, 0.036]] as const

async function openApparatus(page: Page, url = '/') {
  const models = ['/models/lab-apparatus.glb', '/models/lab-weights.glb'].map(path =>
    page.waitForResponse(response => new URL(response.url()).pathname === path, { timeout: 10_000 }))
  const [, ...responses] = await Promise.all([page.goto(url), ...models])
  for (const response of responses) {
    expect(response.ok()).toBe(true)
    expect((await response.body()).subarray(0, 4).toString()).toBe('glTF')
  }
  await expect(page.locator('canvas')).toBeVisible()
  await expect(page.getByText('Загрузка установки…')).toHaveCount(0)
  await expect(page.locator('.viewport > .scene-fallback')).toHaveCount(0)
}

async function projectPoint(page: Page, point: readonly [number, number, number]) {
  const canvas = page.locator('canvas')
  await expect(canvas).toBeVisible()
  const bounds = (await canvas.boundingBox())!
  const leftInset = await page.getByTestId('bench').evaluate(bench => parseFloat(getComputedStyle(bench).paddingLeft))
  const camera = new OrthographicCamera(-bounds.width / 2, bounds.width / 2, bounds.height / 2, -bounds.height / 2)
  camera.zoom = viewZoom(bounds.width - leftInset, bounds.height)
  camera.position.set(...viewPosition)
  camera.lookAt(...viewTarget)
  camera.setViewOffset(bounds.width, bounds.height, -leftInset / 2, 0, bounds.width, bounds.height)
  camera.updateMatrixWorld()
  const screen = new Vector3(...point).project(camera)
  return {
    x: bounds.x + bounds.width * (1 + screen.x) / 2,
    y: bounds.y + bounds.height * (1 - screen.y) / 2,
    bounds,
  }
}

async function dragObject(page: Page, from: readonly [number, number, number], to: readonly [number, number, number]) {
  const start = await projectPoint(page, from)
  const end = await projectPoint(page, to)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 2 })
  await page.mouse.up()
}

async function dragWire(page: Page, worldX: number) {
  const point = await projectPoint(page, [worldX, 0.285, 0])
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 29, point.y, { steps: 2 })
  await page.mouse.up()
}

test('разворачивает установку и сохраняет возможность измерения', async ({ page }) => {
  test.setTimeout(75_000)
  await openApparatus(page)
  const canvas = page.locator('canvas')
  const initial = (await canvas.boundingBox())!
  await page.getByRole('switch', { name: 'Звук' }).click()
  await page.getByRole('button', { name: 'Груз 100 г', exact: true }).click()
  await canvas.hover()
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -100)
  await page.getByRole('button', { name: 'На весь экран', exact: true }).click({ timeout: 3000 })
  const exit = page.getByRole('button', { name: 'Выйти из полноэкранного режима' })
  await expect(exit).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.classList.contains('laboratory'))).toBe(true)
  await expect(page.locator('.experiment-controls')).toBeHidden()
  await expect(page.locator('.instructions')).toBeHidden()
  await expect.poll(async () => {
    const bounds = (await canvas.boundingBox())!
    return Math.round(bounds.y + bounds.height)
  }).toBe(await page.evaluate(() => window.innerHeight))
  await expect.poll(async () => (await canvas.boundingBox())!.x).toBe(0)
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBe(await page.evaluate(() => window.innerWidth))
  await expect.poll(async () => (await canvas.boundingBox())!.height).toBeGreaterThan(initial.height)
  await dragWire(page, -0.110)
  await expect(page.getByTestId('frequency')).toHaveText('70,30')
  await exit.click()
  await expect(page.getByRole('button', { name: 'На весь экран', exact: true })).toBeVisible()
  await expect(page.locator('.experiment-controls')).toBeVisible()
  await expect(page.locator('.instructions')).toBeVisible()
  await expect.poll(async () => (await canvas.boundingBox())!.height, { timeout: 15_000 }).toBeCloseTo(initial.height, 0)
  await expect(page.getByTestId('frequency')).toHaveText('70,30')

  await page.getByRole('button', { name: 'На весь экран', exact: true }).click()
  await expect(exit).toBeVisible()
  await page.evaluate(() => document.exitFullscreen())
  await expect(page.getByRole('button', { name: 'На весь экран', exact: true })).toBeVisible()
})

test('разворачивает установку в окне без поддержки Fullscreen API', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }))
  await page.setViewportSize({ width: 390, height: 844 })
  await openApparatus(page)
  await page.getByRole('button', { name: 'На весь экран', exact: true }).click({ timeout: 3000 })
  const section = page.getByRole('region', { name: 'Лабораторная установка' })
  await expect.poll(() => section.boundingBox()).toMatchObject({ x: 0, y: 0, width: 390, height: 844 })
  await expect(section.locator('.experiment-controls')).toBeHidden()
  await expect(section.locator('.instructions')).toBeHidden()
  await expect.poll(async () => {
    const stage = (await section.locator('.stage').boundingBox())!
    return Math.round(stage.y + stage.height)
  }).toBe(844)
  await expect(page.getByRole('button', { name: 'Выйти из полноэкранного режима' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'На весь экран', exact: true })).toBeFocused()
  await expect(section.locator('.experiment-controls')).toBeVisible()
  await expect(section.locator('.instructions')).toBeVisible()
})

async function imageDifference(page: Page, before: Buffer, after: Buffer, crop?: { x: number; y: number }) {
  return page.evaluate(async ({ images, crop }) => {
    const width = crop ? 7 : 160
    const height = crop ? 7 : 80
    const target = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
    const [before, after] = await Promise.all(images.map(async image => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${image}`)).blob())
      if (crop) target.drawImage(bitmap, crop.x - 3, crop.y - 3, 7, 7, 0, 0, 7, 7)
      else target.drawImage(bitmap, 0, 0, width, height)
      return target.getImageData(0, 0, width, height).data
    }))
    return before.reduce((sum, value, i) => sum + Math.abs(value - after[i]), 0) / before.length
  }, { images: [before, after].map(image => image.toString('base64')), crop })
}

test('при оттягивании движутся крючок и подвешенный груз', async ({ page }) => {
  await openApparatus(page)
  await page.getByRole('switch', { name: 'Звук' }).click()
  await page.getByRole('button', { name: 'Груз 300 г', exact: true }).click()
  const canvas = page.locator('canvas')
  await canvas.scrollIntoViewIfNeeded()
  const rest = await canvas.screenshot({ scale: 'css' })

  const pull = await projectPoint(page, [-0.110, 0.285, 0])
  const hook = await projectPoint(page, [-0.114, 0.120, 0])
  const weight = await projectPoint(page, [-0.127, 0.070, 0])
  const rack = await projectPoint(page, [0.311, 0.027, 0.036])
  const crop = ({ x, y }: { x: number; y: number }) => ({
    x: Math.round(x - pull.bounds.x), y: Math.round(y - pull.bounds.y),
  })

  await page.mouse.move(pull.x, pull.y)
  await page.mouse.down()
  await page.mouse.move(pull.x + 34, pull.y, { steps: 5 })
  const held = await canvas.screenshot({ scale: 'css' })
  expect(await imageDifference(page, rest, held, crop(hook))).toBeGreaterThan(2)
  expect(await imageDifference(page, rest, held, crop(weight))).toBeGreaterThan(2)
  expect(await imageDifference(page, rest, held, crop(rack))).toBeLessThan(1)

  await page.mouse.up()
  await expect(page.getByTestId('frequency')).toHaveText('121,77')
  await expect.poll(async () => imageDifference(page, rest, await canvas.screenshot({ scale: 'css' }), crop(weight)),
    { timeout: 12_000 }).toBeLessThan(1)
})

test('измеряет все девять сочетаний при прямом щипке', async ({ page }) => {
  test.setTimeout(150_000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await openApparatus(page)
  await page.getByRole('switch', { name: 'Звук' }).click()
  const readout = page.getByTestId('frequency')

  for (const string of expected) {
    const emptyBench = await page.locator('canvas').screenshot({ scale: 'css' })
    for (const [index, mass] of [100, 200, 300].entries()) {
      const weight = page.getByRole('button', { name: `Груз ${mass} г`, exact: true })
      await dragObject(page, rack[index], [string.x, 0.115, 0])
      await expect(weight).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByRole('button', { name: string.button, exact: true })).toHaveAttribute('aria-pressed', 'true')
      await expect(readout).toHaveText('—')
      const { x, y, bounds } = await projectPoint(page, [string.x, 0.087 - index * 0.007, 0.012])
      const mounted = await page.locator('canvas').screenshot({ scale: 'css' })
      const contact = { x: Math.round(x - bounds.x), y: Math.round(y - bounds.y) }
      expect(await imageDifference(page, emptyBench, mounted, contact), `Груз ${mass} г под струной ${string.button}`).toBeGreaterThan(18)
      await dragWire(page, string.x)
      const hz = string.readings[index].toFixed(2).replace('.', ',')
      await expect(readout).toHaveText(hz, { timeout: 2500 })
      const row = page.getByRole('row').filter({ hasText: new RegExp(`${string.button.slice(0, 3)}\\s*${mass}`) })
      await expect(row.getByRole('cell').nth(2)).toHaveText(hz)
      await expect(page.getByRole('img', { name: /границы пяти периодов/ })).toBeVisible()
    }
  }
  await expect(page.getByText('Измерено сочетаний: 9 из 9')).toBeVisible()
  expect(errors).toEqual([])
})

test('груз можно вернуть в лоток, а ракурс сбросить', async ({ page }) => {
  test.setTimeout(75_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openApparatus(page)
  const canvas = page.locator('canvas')
  const { x, y, bounds } = await projectPoint(page, rack[1])
  const initial = await canvas.screenshot()
  await page.mouse.click(x, y)
  await expect(page.getByRole('button', { name: 'Груз 200 г', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await dragObject(page, rack[1], [0.16, 0.24, 0])
  await expect(page.getByRole('button', { name: 'Груз 200 г', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await dragObject(page, rack[1], [0.110, 0.115, 0])
  await expect(page.getByRole('button', { name: 'Груз 200 г', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const otherWire = await projectPoint(page, [0, 0.285, 0])
  await page.mouse.click(otherWire.x, otherWire.y)
  await expect(page.getByRole('button', { name: '0,5 мм', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.move(1, 1)
  const withWeight = await canvas.screenshot()
  expect(withWeight.equals(initial)).toBe(false)

  await page.mouse.move(bounds.x + bounds.width * 0.81, bounds.y + bounds.height * 0.34)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * 0.87, bounds.y + bounds.height * 0.38, { steps: 7 })
  await page.mouse.up()
  await page.waitForTimeout(350)
  expect(await imageDifference(page, withWeight, await canvas.screenshot())).toBeGreaterThan(3)
  await page.getByRole('button', { name: 'Сбросить ракурс' }).click()
  await page.mouse.move(1, 1)
  await expect.poll(async () => imageDifference(page, withWeight, await canvas.screenshot()),
    { timeout: 12_000 }).toBeLessThan(0.6)
  await dragObject(page, [0.110, 0.080, 0.006], rack[1])
  await expect(page.getByRole('button', { name: 'Груз 200 г', exact: true })).toHaveAttribute('aria-pressed', 'false')
})

test('можно вынуть и вернуть штекеры датчика, предусилителя и осциллографа', async ({ page }) => {
  test.setTimeout(75_000)
  await openApparatus(page)
  await page.getByRole('switch', { name: 'Звук' }).click()
  await dragObject(page, rack[0], [-0.110, 0.115, 0])
  const frequency = page.getByTestId('frequency')
  const pluck = page.getByRole('button', { name: 'Щипнуть струну' })
  const scope = [-0.411325, 0.024, 0.161] as const
  const looseScope = [-0.411325, 0.015, 0.202] as const
  const amp = [-0.4135, 0.017, -0.129] as const
  const looseAmp = [-0.4135, 0.008, -0.088] as const
  const pickup = [-0.1325, 0.410, -0.0025] as const
  const loosePickup = [-0.1325, 0.396, 0.018] as const
  await pluck.click()
  await expect(frequency).toHaveText('70,30')

  await dragObject(page, pickup, [-0.135, 0.375, 0.027])
  await expect(page.getByText('Кабель струны отключён')).toBeVisible()
  await dragObject(page, loosePickup, pickup)
  await expect(page.getByText('Готов к измерению')).toBeVisible()
  await pluck.click()
  await expect(frequency).toHaveText('70,30')

  await dragObject(page, scope, [-0.395, 0.070, 0.205])
  await expect(page.getByText('Кабель струны отключён')).toBeVisible()
  await expect(frequency).toHaveText('—')
  await dragObject(page, amp, [-0.440, 0.080, -0.095])
  await dragObject(page, looseScope, scope)
  await pluck.click()
  await expect(page.getByText('Кабель струны отключён')).toBeVisible()
  await expect(frequency).toHaveText('—')

  await dragObject(page, looseAmp, amp)
  await expect(page.getByText('Готов к измерению')).toBeVisible()
  await pluck.click()
  await expect(frequency).toHaveText('70,30')
})

test('секундомер идёт по времени модели, а звук при замедлении отключается', async ({ page }) => {
  await page.addInitScript(() => {
    const calls: { frequency: number; wave: string }[] = []
    const noteStops: number[][] = []
    Object.assign(window, { audioCalls: calls, noteStops })
    const create = AudioContext.prototype.createOscillator
    AudioContext.prototype.createOscillator = function () {
      const oscillator = create.call(this)
      const stopTimes: number[] = []
      noteStops.push(stopTimes)
      const stop = oscillator.stop.bind(oscillator)
      oscillator.stop = time => {
        stopTimes.push(time ?? 0)
        stop(time)
      }
      const set = oscillator.frequency.setValueAtTime.bind(oscillator.frequency)
      oscillator.frequency.setValueAtTime = (frequency, time) => {
        calls.push({ frequency, wave: oscillator.type })
        return set(frequency, time)
      }
      return oscillator
    }
  })
  await page.goto('/')
  const tones = () => page.evaluate(() => (window as Window & {
    audioCalls?: { frequency: number; wave: string }[]
  }).audioCalls)
  const readout = page.getByTestId('frequency')
  const slowdown = page.getByRole('switch', { name: 'Замедление ×40' })
  const sound = page.getByRole('switch', { name: 'Звук' })
  const pluck = page.getByRole('button', { name: 'Щипнуть струну' })

  await expect(pluck).toBeDisabled()
  await page.getByRole('button', { name: 'Груз 300 г', exact: true }).click()
  await pluck.press('Enter')
  await slowdown.press('Space')
  const [stopTimes] = await page.evaluate(() => (window as Window & { noteStops: number[][] }).noteStops)
  expect(stopTimes).toHaveLength(2)
  expect(stopTimes[1]).toBeLessThan(stopTimes[0])
  await page.getByRole('button', { name: 'Пуск', exact: true }).press('Space')
  await pluck.press('Enter')
  await expect(page.getByText('Измеряет пять периодов…')).toBeVisible()
  await page.waitForTimeout(550)
  await page.getByRole('button', { name: 'Стоп', exact: true }).press('Space')
  const stopwatch = page.getByTestId('stopwatch')
  const stoppedValue = Number((await stopwatch.innerText()).replace(',', '.'))
  expect(stoppedValue).toBeGreaterThan(0.01)
  expect(stoppedValue).toBeLessThan(0.16)
  await expect(readout).toHaveText('121,77', { timeout: 7000 })
  expect(await tones()).toEqual([
    { frequency: expect.closeTo(121.767, 2), wave: 'triangle' },
  ])
  await page.getByRole('button', { name: 'Сброс', exact: true }).click()
  await expect(stopwatch).toHaveText('0,000')

  await slowdown.click()
  await pluck.click()
  await expect(readout).toHaveText('121,77')
  expect(await tones()).toEqual([
    { frequency: expect.closeTo(121.767, 2), wave: 'triangle' },
    { frequency: expect.closeTo(121.767, 2), wave: 'triangle' },
  ])
  await sound.click()
  await pluck.click()
  await expect(readout).toHaveText('121,77')
  expect(await tones()).toHaveLength(2)
  await page.getByRole('button', { name: '0,4 мм', exact: true }).click()
  await expect(readout).toHaveText('—')
  await expect(page.getByText('Измерено сочетаний: 1 из 9')).toBeVisible()
})

test('опыт работает касанием на узком экране', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  try {
    await openApparatus(page, baseURL!)
    await page.getByRole('switch', { name: 'Звук' }).tap()
    await page.locator('canvas').scrollIntoViewIfNeeded()
    const cdp = await page.context().newCDPSession(page)
    const from = await projectPoint(page, rack[0])
    const hook = await projectPoint(page, [-0.110, 0.115, 0])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] })
    for (const progress of [0.25, 0.5, 0.75, 1]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{
        x: from.x + (hook.x - from.x) * progress, y: from.y + (hook.y - from.y) * progress,
      }] })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(page.getByRole('button', { name: 'Груз 100 г', exact: true })).toHaveAttribute('aria-pressed', 'true')
    const { x, y } = await projectPoint(page, [-0.110, 0.285, 0])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (const dx of [5, 12, 18, 23]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y }] })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(page.getByTestId('frequency')).toHaveText('70,30')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  } finally {
    await page.close()
  }
})

test('при недоступном GLB можно выполнить опыт кнопками', async ({ page }) => {
  await page.route('**/lab-apparatus.glb', route => route.abort())
  await page.goto('/')
  await expect(page.getByRole('img', { name: /Установка V3.1/ })).toBeVisible()
  await page.getByRole('switch', { name: 'Звук' }).click()
  await page.getByRole('button', { name: 'Груз 200 г', exact: true }).click()
  await page.getByRole('button', { name: 'Щипнуть струну' }).click()
  await expect(page.getByTestId('frequency')).toHaveText('99,42')
  await page.getByText('Разъёмы выбранной струны', { exact: true }).focus()
  await page.keyboard.press('Enter')
  const socket = page.getByRole('button', { name: 'Осциллограф', exact: true })
  await socket.focus()
  await page.keyboard.press('Space')
  await expect(socket).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByText('Кабель струны отключён')).toBeVisible()
  await page.getByRole('button', { name: 'Щипнуть струну' }).click()
  await expect(page.getByTestId('frequency')).toHaveText('—')
  await socket.focus()
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Щипнуть струну' }).click()
  await expect(page.getByTestId('frequency')).toHaveText('99,42')
})
