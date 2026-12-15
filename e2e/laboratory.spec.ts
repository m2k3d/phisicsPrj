import { expect, test, type Page } from '@playwright/test'
import { OrthographicCamera, Vector3 } from 'three'
import horizStops from '../assets/blender/v3/horiz.json' with { type: 'json' }
import vertStops from '../assets/blender/v3/vert.json' with { type: 'json' }
import { scopePosition, scopeTarget, scopeZoom, viewPosition, viewTarget, viewZoom } from '../src/scene/view'

const expected = [
  { button: '0,3 мм', x: -0.110, readings: [70.30, 99.42, 121.77] },
  { button: '0,4 мм', x: 0, readings: [52.73, 74.57, 91.33] },
  { button: '0,5 мм', x: 0.110, readings: [42.18, 59.65, 73.06] },
]
const rack = [[0.249, 0.019, 0.036], [0.311, 0.027, 0.036], [0.373, 0.034, 0.036]] as const
const horizCap = [-0.243325, 0.129, 0.15761] as const
const vertCap = [-0.202325, 0.129, 0.15761] as const
const watchKeys = {
  reset: [-0.144, 0.056407, 0.156660],
  toggle: [-0.106, 0.056407, 0.156660],
  mark: [-0.125, 0.057255, 0.156130],
} as const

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

async function projectPoint(page: Page, point: readonly [number, number, number], focused = false) {
  const canvas = page.locator('canvas')
  await expect(canvas).toBeVisible()
  const bounds = (await canvas.boundingBox())!
  const leftInset = await page.getByTestId('bench').evaluate(bench => parseFloat(getComputedStyle(bench).paddingLeft))
  const camera = new OrthographicCamera(-bounds.width / 2, bounds.width / 2, bounds.height / 2, -bounds.height / 2)
  const zoom = focused ? scopeZoom : viewZoom
  camera.zoom = zoom(bounds.width - leftInset, bounds.height)
  camera.position.set(...(focused ? scopePosition : viewPosition))
  camera.lookAt(...(focused ? scopeTarget : viewTarget))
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
  const scope = page.getByLabel('Состояние осциллографа')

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
      await expect(scope).toContainText(`${hz} Гц`, { timeout: 2500 })
      const row = page.getByRole('row').filter({ hasText: new RegExp(`${string.button.slice(0, 3)}\\s*${mass}`) })
      await expect(row.getByRole('cell').nth(2)).toHaveText(hz)
      await expect(page.getByRole('img', { name: /границы пяти периодов/ })).toBeVisible()
    }
  }
  await expect(page.getByText('Измерено сочетаний: 9 из 9')).toBeVisible()
  await expect(page.locator('.plot text[y="141"]')).toHaveText(['0', '25', '50', '75', '100', 'мс'])
  expect(errors).toEqual([])
})

test('клавиши и поверхность осциллографа принимают ввод в 3D', async ({ page }, testInfo) => {
  test.setTimeout(75_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openApparatus(page)
  await page.getByRole('switch', { name: 'Звук' }).click()
  await page.getByRole('button', { name: 'Груз 100 г', exact: true }).click()
  const screen = page.getByLabel('Состояние осциллографа')
  const canvas = page.locator('canvas')
  await canvas.scrollIntoViewIfNeeded()
  const display = await projectPoint(page, [-0.346325, 0.0987, 0.14916])
  await page.mouse.click(display.x, display.y)
  await expect(page.getByRole('button', { name: 'Общий вид' })).toBeVisible()

  const mouse = async (x: number, y: number) => {
    const point = await projectPoint(page, [x, y, 0.1544], true)
    await page.mouse.click(point.x, point.y)
  }
  const single = await projectPoint(page, [-0.228325, 0.090, 0.1544], true)
  await page.mouse.move(single.x, single.y)
  await page.mouse.down()
  await expect(screen).not.toContainText('Ожидание щипка')
  await page.mouse.move(single.x + 55, single.y)
  await page.mouse.up()
  await expect(screen).not.toContainText('Ожидание щипка')

  await mouse(-0.215325, 0.051) // CH4
  await expect(screen).toContainText('CH4 · Нет сигнала')
  await mouse(-0.254325, 0.051)
  await mouse(-0.228325, 0.090)
  await expect(screen).toContainText('CH1 · Ожидание щипка')
  await page.getByRole('button', { name: 'Общий вид' }).click()
  await dragWire(page, -0.110)
  await expect(screen).toContainText('Остановлен · 70,30 Гц')

  await page.getByRole('button', { name: 'Осциллограф крупнее' }).click()
  await expect(page.getByRole('button', { name: 'Общий вид' })).toBeVisible()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await mouse(-0.250325, 0.090) // Auto
  await mouse(-0.250325, 0.105) // Cursor
  await expect(screen).toContainText('Курсоры')
  for (const x of [-0.397, -0.341]) {
    const point = await projectPoint(page, [x, 0.099, 0.14916], true)
    await page.mouse.click(point.x, point.y)
  }
  const interval = /Δt (\d+,\d) мс/
  await expect(screen).toContainText(interval)
  const deltaMs = async () => Number((await screen.textContent())?.match(interval)?.[1].replace(',', '.'))
  const before = await deltaMs()
  const horiz = await projectPoint(page, horizCap, true)
  const select = await projectPoint(page, [-0.197325, 0.051, 0.1593], true)
  const wheel = async (point: { x: number; y: number }, dy: number) => {
    await page.mouse.move(point.x, point.y)
    await page.mouse.wheel(0, dy)
  }
  const turn = async (point: { x: number; y: number }, dx: number) => {
    await page.mouse.move(point.x, point.y)
    await page.mouse.down()
    await page.mouse.move(point.x + dx, point.y, { steps: 4 })
    await page.mouse.up()
  }
  await wheel(horiz, -100)
  await expect(screen).toContainText('10 мс/дел')
  await wheel(horiz, -100)
  await expect(screen).toContainText('5 мс/дел')
  expect(await deltaMs()).toBe(before)

  const vertical = await projectPoint(page, vertCap, true)
  await wheel(vertical, 100)
  await expect(screen).toContainText('5 мс/дел · 1 отн. ед./дел')
  expect(await deltaMs()).toBe(before)

  await wheel(select, -100)
  await expect.poll(deltaMs).toBeCloseTo(before + 0.1, 1)
  await page.mouse.click(select.x, select.y)
  await expect(screen).toContainText(/ · A \d+,\d мс/)
  await wheel(select, 100)
  await expect.poll(deltaMs).toBeCloseTo(before + 0.2, 1)
  await turn(horiz, -33)
  await expect(screen).toContainText('20 мс/дел')
  await expect(screen).toContainText('Остановлен · 70,30 Гц')
  await canvas.screenshot({ scale: 'css', path: testInfo.outputPath('oscilloscope.png') })
  await mouse(-0.228325, 0.105) // Measure
  await expect(screen).not.toContainText('70,30 Гц')
  await mouse(-0.192325, 0.020) // Power
  await expect(screen).toHaveText('Выключен')
  await mouse(-0.192325, 0.020)
  await expect(screen).toContainText('CH1')
  await expect(screen).not.toContainText('70,30 Гц')

  const beforeCameraZoom = await canvas.screenshot({ scale: 'css' })
  const bounds = (await canvas.boundingBox())!
  await wheel({ x: bounds.x + bounds.width - 70, y: bounds.y + bounds.height / 2 }, -100)
  await expect.poll(async () => imageDifference(page, beforeCameraZoom, await canvas.screenshot({ scale: 'css' })),
    { timeout: 15_000 }).toBeGreaterThan(2)
  await expect(screen).toContainText('20 мс/дел')
})

for (const { name, cap, stops } of [
  { name: 'HORIZ', cap: horizCap, stops: horizStops },
  { name: 'VERT', cap: vertCap, stops: vertStops },
]) test(`${name} совмещает указатель с рисками и останавливается на краях шкалы`, async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openApparatus(page)
  await expect(page).toHaveTitle('Стоячие волны на струне')
  await expect(page.locator('vite-error-overlay')).toHaveCount(0)
  await page.getByRole('switch', { name: 'Звук' }).click()
  await page.getByRole('button', { name: 'Груз 100 г', exact: true }).click()
  await page.getByRole('button', { name: 'Щипнуть струну' }).click()
  const screen = page.getByLabel('Состояние осциллографа')
  await expect(screen).toContainText('70,30 Гц')
  await page.getByRole('button', { name: 'Осциллограф крупнее' }).click()
  const canvas = page.locator('canvas')
  await canvas.scrollIntoViewIfNeeded()
  const center = await projectPoint(page, cap, true)
  const wheel = async (delta: number) => {
    await page.mouse.move(center.x, center.y)
    await page.mouse.wheel(0, delta)
  }
  async function checkPointer(index: number, save = false) {
    const stop = stops[index]
    const value = 'msPerDiv' in stop ? stop.msPerDiv : stop.unitsPerDiv
    const unit = 'msPerDiv' in stop ? 'мс/дел' : 'отн. ед./дел'
    await expect(screen).toContainText(` · ${value.toLocaleString('ru-RU')} ${unit}`)
    if (name === 'VERT') await expect(screen).toContainText('20 мс/дел')
    // Sample the white inlay 4 mm from the shaft in the rendered WebGL image.
    const a = stop.clockwiseDeg * Math.PI / 180
    const point = await projectPoint(page, [
      cap[0] + 0.004 * Math.sin(a), cap[1] + 0.004 * Math.cos(a), cap[2],
    ], true)
    const shot = await canvas.screenshot({ scale: 'css', path: save ? testInfo.outputPath(`${name.toLowerCase()}-${value}.png`) : undefined })
    const brightness = await page.evaluate(async ({ png, x, y }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
      const ctx = new OffscreenCanvas(3, 3).getContext('2d')!
      ctx.drawImage(bitmap, x - 1, y - 1, 3, 3, 0, 0, 3, 3)
      bitmap.close()
      const pixels = ctx.getImageData(0, 0, 3, 3).data
      return pixels.reduce((sum, v, i) => sum + (i % 4 === 3 ? 0 : v), 0) / 27
    }, { png: shot.toString('base64'), x: Math.floor(point.x - point.bounds.x), y: Math.floor(point.y - point.bounds.y) })
    expect(brightness, `Указатель на ${value} ${unit}`).toBeGreaterThan(150)
  }
  await wheel(100)
  await checkPointer(0, true)
  for (let i = 1; i < stops.length; i++) {
    await wheel(-100)
    await checkPointer(i, true)
  }
  await wheel(-100)
  await checkPointer(stops.length - 1)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.mouse.down()
  await page.mouse.move(center.x - 100, center.y)
  await page.mouse.up()
  await expect(async () => checkPointer(0)).toPass({ timeout: 20_000 })
  if (name === 'VERT') {
    const auto = await projectPoint(page, [-0.250325, 0.090, 0.1544], true)
    await page.mouse.click(auto.x, auto.y)
    await expect(async () => checkPointer(2)).toPass({ timeout: 20_000 })
  }
  await expect(screen).toContainText('70,30 Гц')
  expect(errors).toEqual([])
})

test('выбор корпуса приближает осциллограф и возвращает общий ракурс', async ({ page }, testInfo) => {
  test.setTimeout(75_000)
  await openApparatus(page)
  const canvas = page.locator('canvas')
  await canvas.scrollIntoViewIfNeeded()
  const display = await projectPoint(page, [-0.346325, 0.0987, 0.14916])
  await page.mouse.move(display.x, display.y)
  await page.mouse.down()
  await page.mouse.move(display.x + 20, display.y, { steps: 3 })
  await page.mouse.up()
  await expect(page.getByRole('button', { name: 'Общий вид' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Сбросить ракурс' }).click()

  const wide = await canvas.screenshot({ scale: 'css' })
  await page.mouse.click(display.x, display.y)
  await expect(page.getByRole('button', { name: 'Общий вид' })).toBeVisible()
  await expect.poll(async () => imageDifference(page, wide, await canvas.screenshot({ scale: 'css' })),
    { timeout: 20_000 }).toBeGreaterThan(14)
  await canvas.screenshot({ scale: 'css', path: testInfo.outputPath('scope-close-up.png') })
  await page.getByRole('button', { name: 'Общий вид' }).click()
  await expect.poll(async () => imageDifference(page, wide, await canvas.screenshot({ scale: 'css' })),
    { timeout: 20_000 }).toBeLessThan(1)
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
  const pickup = [-0.139, 0.410, -0.0025] as const
  const loosePickup = [-0.139, 0.396, 0.018] as const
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

test('кнопки 3D-секундомера запускают, фиксируют и сбрасывают время', async ({ page }, testInfo) => {
  test.setTimeout(75_000)
  await openApparatus(page)
  const canvas = page.locator('canvas')
  await canvas.scrollIntoViewIfNeeded()
  const readout = page.getByTestId('stopwatch')
  const seconds = async () => Number((await readout.innerText()).replace(',', '.'))
  const click = async (key: keyof typeof watchKeys) => {
    const point = await projectPoint(page, watchKeys[key])
    await page.mouse.click(point.x, point.y)
  }
  await click('toggle')
  await expect(page.getByRole('button', { name: 'Стоп', exact: true })).toBeVisible()
  await expect.poll(seconds).toBeGreaterThan(0)
  await click('mark')
  await expect(page.getByText('Метка зафиксирована · отсчёт идёт')).toBeVisible()
  const marked = await seconds()
  await canvas.screenshot({ scale: 'css', path: testInfo.outputPath('stopwatch-mark.png') })
  expect(await seconds()).toBe(marked)
  await click('mark')
  await expect(page.getByText('Метка зафиксирована · отсчёт идёт')).toHaveCount(0)
  await expect.poll(seconds).toBeGreaterThan(marked)
  await click('toggle')
  await expect(page.getByRole('button', { name: 'Пуск', exact: true })).toBeVisible()
  const stopped = await seconds()
  expect(stopped).toBeGreaterThan(marked)
  await click('reset')
  await expect(readout).toHaveText('0,000')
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

test('опыт работает касанием на узком экране', async ({ browser, baseURL }, testInfo) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openApparatus(page, baseURL!)
    await page.getByRole('switch', { name: 'Звук' }).tap()
    await page.locator('canvas').scrollIntoViewIfNeeded()
    const watchStart = await projectPoint(page, watchKeys.toggle)
    await page.touchscreen.tap(watchStart.x, watchStart.y)
    await expect(page.getByRole('button', { name: 'Стоп', exact: true })).toBeVisible()
    const watchReset = await projectPoint(page, watchKeys.reset)
    await page.touchscreen.tap(watchReset.x, watchReset.y)
    await expect(page.getByRole('button', { name: 'Пуск', exact: true })).toBeVisible()
    await expect(page.getByTestId('stopwatch')).toHaveText('0,000')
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
    const display = await projectPoint(page, [-0.346325, 0.0987, 0.14916])
    await page.touchscreen.tap(display.x, display.y)
    await expect(page.getByRole('button', { name: 'Общий вид' })).toBeVisible()
    const horiz = await projectPoint(page, horizCap, true)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: horiz.x, y: horiz.y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: horiz.x + 18, y: horiz.y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(page.getByLabel('Состояние осциллографа')).toContainText('10 мс/дел')
    const vert = await projectPoint(page, vertCap, true)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: vert.x, y: vert.y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: vert.x + 18, y: vert.y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(page.getByLabel('Состояние осциллографа')).toContainText('10 мс/дел · 0,5 отн. ед./дел')
    await page.locator('canvas').screenshot({ path: testInfo.outputPath('horiz-mobile.png') })
    const single = await projectPoint(page, [-0.228325, 0.090, 0.1544], true)
    await page.touchscreen.tap(single.x, single.y)
    await expect(page.getByLabel('Состояние осциллографа')).toContainText('Ожидание щипка')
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
