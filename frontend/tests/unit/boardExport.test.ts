import { describe, expect, it } from 'vitest'
import { serializeBoardJson, serializeBoardSvg } from '../../src/services/boardExport'
import { migrateBoardDocument } from '../../src/features/editor/validation/boardDocumentSchema'
import type { CanvasObject } from '../../src/types/canvas'

describe('board export', () => {
  it('exports versioned JSON with explicit freehand point formats', () => {
    const json = serializeBoardJson({
      title: 'Board',
      objects: [{
        id: 'stroke',
        type: 'freehand',
        x: 0,
        y: 0,
        width: 10,
        height: 0,
        rotation: 0,
        fill: 'transparent',
        stroke: '#20211F',
        strokeWidth: 2,
        points: [0, 0, 0.5, 10, 0, 0.5],
      }],
    })
    const parsed = migrateBoardDocument(JSON.parse(json))

    expect(parsed.version).toBe(2)
    expect(parsed.objects[0].pointsFormat).toBe('xy-pressure-v1')
  })

  it('escapes SVG text and preserves pressure variation in freehand strokes', () => {
    const text: CanvasObject = {
      id: 'text',
      type: 'text',
      x: 10,
      y: 20,
      width: 200,
      height: 30,
      rotation: 0,
      fill: 'transparent',
      stroke: '#20211F',
      strokeWidth: 1,
      text: '<script>alert("x")</script> & "safe"',
    }
    const stroke: CanvasObject = {
      id: 'stroke',
      type: 'freehand',
      x: 0,
      y: 0,
      width: 10,
      height: 0,
      rotation: 0,
      fill: 'transparent',
      stroke: '#20211F',
      strokeWidth: 10,
      points: [0, 0, 0.2, 10, 0, 0.8],
      pointsFormat: 'xy-pressure-v1',
    }
    const svg = serializeBoardSvg({ title: 'A & B', objects: [text, stroke] })

    expect(svg).toContain('<title>A &amp; B</title>')
    expect(svg).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &quot;safe&quot;')
    expect(svg).not.toContain('<script>')
    expect(svg).toContain('stroke-width="5"')
  })

  it('embeds supported image data in SVG output', () => {
    const image: CanvasObject = {
      id: 'image',
      type: 'image',
      x: 10,
      y: 20,
      width: 320,
      height: 220,
      rotation: 0,
      fill: 'transparent',
      stroke: '#20211F',
      strokeWidth: 1,
      imageUrl: 'data:image/png;base64,AAAA',
    }

    expect(serializeBoardSvg({ title: 'Image board', objects: [image] }))
      .toContain('href="data:image/png;base64,AAAA"')
  })

  it('rejects image objects without supported embedded data', () => {
    const image: CanvasObject = {
      id: 'image',
      type: 'image',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      rotation: 0,
      fill: 'transparent',
      stroke: '#20211F',
      strokeWidth: 1,
      imageUrl: 'https://example.test/image.png',
    }

    expect(() => serializeBoardSvg({ title: 'Image board', objects: [image] })).toThrow(/supported embedded image data/)
  })
})
