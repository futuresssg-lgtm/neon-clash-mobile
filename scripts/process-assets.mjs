import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const jobs = [
  { input: 'source-assets/neon-arena.png', output: 'public/assets/neon-arena.webp', height: 540, removeGrid: false, quality: 84 },
  { input: 'source-assets/nova-idle.png', output: 'public/assets/nova-idle.webp', height: 384, removeGrid: true, quality: 90 },
  { input: 'source-assets/ember-idle.png', output: 'public/assets/ember-idle.webp', height: 384, removeGrid: true, quality: 90 },
  { input: 'source-assets/nova-punch.png', output: 'public/assets/nova-punch.webp', height: 384, removeGrid: true, quality: 90 },
  { input: 'source-assets/ember-kick.png', output: 'public/assets/ember-kick.webp', height: 384, removeGrid: true, quality: 90 },
  { input: 'source-assets/ko-finish.png', output: 'public/assets/ko-finish.webp', height: 320, removeGrid: true, quality: 91 },
]

async function removePreviewGrid(input) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const pixelCount=info.width*info.height
  const visited=new Uint8Array(pixelCount)
  const queue=new Int32Array(pixelCount)
  let head=0,tail=0
  const isBackground=(pixel) => {
    const offset=pixel*4,r=data[offset],g=data[offset+1],b=data[offset+2]
    const high=Math.max(r,g,b),low=Math.min(r,g,b)
    return high>52&&low>42&&(high-low)/high<.46
  }
  const enqueue=(pixel) => { if(!visited[pixel]&&isBackground(pixel)){visited[pixel]=1;queue[tail++]=pixel} }
  for(let x=0;x<info.width;x++){enqueue(x);enqueue((info.height-1)*info.width+x)}
  for(let y=0;y<info.height;y++){enqueue(y*info.width);enqueue(y*info.width+info.width-1)}
  while(head<tail){
    const pixel=queue[head++],x=pixel%info.width,y=Math.floor(pixel/info.width)
    data[pixel*4+3]=0
    if(x>0)enqueue(pixel-1);if(x<info.width-1)enqueue(pixel+1);if(y>0)enqueue(pixel-info.width);if(y<info.height-1)enqueue(pixel+info.width)
  }
  return sharp(data, { raw: info }).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 } })
}

for (const job of jobs) {
  const input = resolve(root, job.input)
  const output = resolve(root, job.output)
  await mkdir(dirname(output), { recursive: true })
  const pipeline = job.removeGrid ? await removePreviewGrid(input) : sharp(input)
  await pipeline.resize({ height: job.height, withoutEnlargement: true }).webp({ quality: job.quality, alphaQuality: 100 }).toFile(output)
  console.log(`${job.output}`)
}
