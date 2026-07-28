/** 原创 2D 格斗核心：固定 60Hz，逻辑、姿态和渲染分离。 */
const W = 960
const H = 540
const FLOOR = 438
const STEP = 1000 / 60

type State = 'idle'|'turn'|'walk'|'dash'|'backdash'|'jump'|'crouch'|'block'|'hitstun'|'blockstun'|'knockdown'|'wakeup'|'attack'|'roll'
type Button = 'a'|'b'|'c'|'d'
type InputKey = 'left'|'right'|'up'|'down'|Button
type Input = Record<InputKey, boolean>
type Box = { x:number; y:number; w:number; h:number }
type RoundPhase = 'fight'|'koFreeze'|'koBanner'|'roundEnd'
type FinishReason = 'KO'|'TIME'
type Move = {
  id:string; button:Button; startup:number; active:number; recovery:number
  damage:number; hitstun:number; blockstun:number; pushback:number; chip:number
  cancel?:string[]
}
type HitEvent = { x:number; y:number; blocked:boolean; knockout:boolean; heavy:boolean }
type InputBuffer = Record<InputKey,number>

const cleanInput = ():Input => ({ left:false,right:false,up:false,down:false,a:false,b:false,c:false,d:false })
const cleanBuffer = ():InputBuffer => ({ left:0,right:0,up:0,down:0,a:0,b:0,c:0,d:0 })
const clearInput = (input:Input) => { for (const key of Object.keys(input) as InputKey[]) input[key] = false }

const MOVES:Move[] = [
  {id:'jab',button:'a',startup:4,active:3,recovery:9,damage:40,hitstun:12,blockstun:8,pushback:4,chip:0,cancel:['special','super']},
  {id:'kick',button:'b',startup:6,active:4,recovery:13,damage:62,hitstun:16,blockstun:10,pushback:7,chip:1,cancel:['special','super']},
  {id:'heavyPunch',button:'c',startup:10,active:4,recovery:18,damage:94,hitstun:23,blockstun:13,pushback:12,chip:3,cancel:['special','super']},
  {id:'heavyKick',button:'d',startup:12,active:5,recovery:20,damage:110,hitstun:27,blockstun:15,pushback:16,chip:4,cancel:['special','super']},
  {id:'special',button:'c',startup:8,active:8,recovery:18,damage:135,hitstun:30,blockstun:16,pushback:18,chip:7,cancel:['super']},
  {id:'super',button:'d',startup:7,active:13,recovery:25,damage:245,hitstun:42,blockstun:20,pushback:30,chip:12},
]

class Fighter {
  state:State = 'idle'
  x:number
  y = FLOOR
  vx = 0
  vy = 0
  facing:1|-1
  turnFrom:1|-1
  health = 1000
  meter = 0
  stateFrame = 0
  move:Move|null = null
  moveFrame = 0
  hitstop = 0
  invincible = 0
  stunFrames = 0
  hitThisMove = false
  inputLatched = false
  inputHistory:string[] = []
  walkPhase = 0
  previousX:number
  renderPreviousX:number
  renderPreviousY:number
  readonly tint:string
  readonly name:string

  constructor(name:string, x:number, facing:1|-1, tint:string) {
    this.name = name
    this.x = x
    this.previousX = x
    this.renderPreviousX=x
    this.renderPreviousY=FLOOR
    this.facing = facing
    this.turnFrom = facing
    this.tint = tint
  }

  get push():Box { return {x:this.x-23,y:this.y-102,w:46,h:102} }
  hurt():Box {
    if (this.state === 'knockdown') return {x:this.x-57,y:FLOOR-44,w:114,h:42}
    if (this.state === 'crouch') return {x:this.x-28,y:this.y-76,w:56,h:74}
    return {x:this.x-27,y:this.y-110,w:54,h:106}
  }
  hit():Box|null {
    if (this.state !== 'attack' || !this.move || this.moveFrame < this.move.startup || this.moveFrame >= this.move.startup + this.move.active) return null
    const reach = this.move.id.includes('Kick') ? 72 : this.move.id === 'super' ? 115 : this.move.id === 'special' ? 92 : 58
    return {x:this.x+(this.facing>0?20:-20-reach),y:this.y-86,w:reach,h:38}
  }

  reset(x:number, facing:1|-1) { Object.assign(this, new Fighter(this.name, x, facing, this.tint)) }
  capturePrevious(){this.renderPreviousX=this.x;this.renderPreviousY=this.y}
  setState(next:State) { if (this.state !== next) { this.state = next; this.stateFrame = 0 } }
  canTurn() { return ['idle','walk','dash','crouch','block','wakeup','turn'].includes(this.state) }
  face(direction:1|-1) {
    if (direction === this.facing || !this.canTurn()) return
    this.turnFrom = this.facing
    this.facing = direction
    this.setState('turn')
  }

  update(input:Input, easy:boolean) {
    if (this.hitstop > 0) { this.hitstop--; return }
    this.stateFrame++
    if (this.invincible > 0) this.invincible--
    const dir = (input.right?1:0) - (input.left?1:0)
    const relative = dir * this.facing
    const pressed = input.a || input.b || input.c || input.d
    if (!pressed) this.inputLatched = false
    this.inputHistory.push(`${input.down?'2':''}${input.right?'6':''}${input.left?'4':''}${input.up?'8':''}${input.a?'A':''}${input.b?'B':''}${input.c?'C':''}${input.d?'D':''}`)
    if (this.inputHistory.length > 10) this.inputHistory.shift()

    if (this.state === 'hitstun' || this.state === 'blockstun') {
      this.x += this.vx
      this.vx *= .78
      if (this.stateFrame >= this.stunFrames) this.setState('idle')
      return
    }
    if (this.state === 'knockdown') return
    if (this.state === 'roll') {
      this.x+=this.vx;this.vx*=.88
      if(this.stateFrame>=20){this.vx=0;this.setState('idle')}
      return
    }
    if (this.state === 'wakeup') {
      if (this.stateFrame > 14) this.setState('idle')
      return
    }
    if (this.state === 'turn') {
      if (this.stateFrame >= 6) this.setState('idle')
      return
    }
    if (this.state === 'attack') {
      this.moveFrame++
      const total = this.move!.startup + this.move!.active + this.move!.recovery
      if (this.moveFrame >= total) { this.move = null; this.setState('idle') }
      return
    }
    if (this.state === 'jump') {
      this.vy += .78
      this.x += this.vx
      this.y += this.vy
      if (this.y >= FLOOR) { this.y=FLOOR; this.vy=0; this.vx=0; this.setState('idle') }
      return
    }
    if (input.up) {
      this.setState('jump')
      this.vy = -14 - (input.down ? 3 : 0)
      this.vx = dir * 4.2
      return
    }
    if (pressed && !this.inputLatched) {
      this.inputLatched = true
      if(input.a&&input.b){this.invincible=14;this.vx=this.facing*8;this.setState('roll');return}
      const button = ['d','c','b','a'].find(key => input[key as Button]) as Button
      const move = easy && input.c ? MOVES[4]
        : this.command('236236') && input.d && this.meter >= 100 ? MOVES[5]
        : this.command('236') && input.c ? MOVES[4]
        : MOVES.find(item => item.button === button)!
      this.move = move
      this.moveFrame = 0
      this.hitThisMove = false
      if (move.id === 'super') this.meter -= 100
      this.setState('attack')
      return
    }
    if (input.down) { this.setState('crouch'); return }
    if (relative < 0) { this.setState('block'); return }
    if (dir) {
      const wasMoving = this.state === 'walk' || this.state === 'dash'
      const dash = relative > 0 && wasMoving && this.stateFrame < 8
      this.setState(dash ? 'dash' : 'walk')
      this.x += dir * (dash ? 6 : 3.25)
      this.walkPhase += Math.abs(this.x - this.previousX) * .23
    } else this.setState('idle')
    this.previousX = this.x
    this.x = Math.max(45, Math.min(W-45, this.x))
  }

  command(value:string) {
    const history = this.inputHistory.join('|')
    return value === '236236' ? /2.*6.*2.*6/.test(history) : value === '236' ? /2.*6/.test(history) : false
  }

  attack(other:Fighter):HitEvent|null {
    const box = this.hit()
    if (!box || this.hitThisMove || other.invincible || !overlap(box, other.hurt())) return null
    this.hitThisMove = true
    const move = this.move!
    const blocking = other.state === 'block' || (other.state === 'crouch' && (other.x-this.x)*other.facing > 0)
    const damage = blocking ? move.chip : move.damage
    this.hitstop = other.hitstop = blocking ? 5 : move.id === 'super' ? 13 : 8
    other.vx = this.facing * move.pushback * .28
    other.health = Math.max(0, other.health - damage)
    other.meter = Math.min(100, other.meter + (blocking ? 2 : 8))
    this.meter = Math.min(100, this.meter + 12)
    other.move = null
    other.moveFrame = 0
    other.hitThisMove = false
    other.stunFrames = blocking ? move.blockstun : move.hitstun
    other.setState(blocking ? 'blockstun' : other.health === 0 ? 'knockdown' : 'hitstun')
    return {x:box.x+box.w/2,y:box.y+box.h/2,blocked:blocking,knockout:other.health===0,heavy:move.damage>=90}
  }
}

const overlap = (a:Box,b:Box) => a.x < b.x+b.w && a.x+a.w > b.x && a.y < b.y+b.h && a.y+a.h > b.y

export class FightGame {
  private readonly canvas:HTMLCanvasElement
  private readonly c:CanvasRenderingContext2D
  private p1 = new Fighter('NOVA',280,1,'#39d7e8')
  private p2 = new Fighter('EMBER',680,-1,'#e84a4c')
  private readonly input = cleanInput()
  private readonly p2Input = cleanInput()
  private readonly frameInput = cleanInput()
  private readonly p2FrameInput = cleanInput()
  private readonly inputBuffer = cleanBuffer()
  private readonly p2InputBuffer = cleanBuffer()
  private last = 0
  private acc = 0
  private raf = 0
  private running = false
  private debug = false
  private easy = false
  private mode:'ai'|'local'|'training' = 'ai'
  private time = 99
  private ticks = 0
  private timerFrames = 0
  private round = 1
  private roundIntroFrame = 90
  private wins = [0,0]
  private roundPhase:RoundPhase = 'fight'
  private finishFrame = 0
  private finishReason:FinishReason = 'KO'
  private roundWinner = 0
  private screenShake = 0
  private hitFlash = 0
  private hitX = 0
  private hitY = 0
  private readonly stage = new Image()
  private readonly idleArt = [new Image(),new Image()]
  private readonly actionArt = [new Image(),new Image()]
  private readonly koArt = new Image()
  private readonly resizeHandler = () => this.resize()
  private readonly keyHandler = (event:KeyboardEvent) => this.onKey(event)
  private resizeObserver:ResizeObserver|null = null

  constructor(canvas:HTMLCanvasElement) {
    this.canvas = canvas
    this.c = canvas.getContext('2d')!
    const assetUrl = (file:string) => `${import.meta.env.BASE_URL}assets/${file}`
    this.stage.src = assetUrl('neon-arena.webp')
    this.idleArt[0].src = assetUrl('nova-idle.webp')
    this.idleArt[1].src = assetUrl('ember-idle.webp')
    this.actionArt[0].src = assetUrl('nova-punch.webp')
    this.actionArt[1].src = assetUrl('ember-kick.webp')
    this.koArt.src = assetUrl('ko-finish.webp')
  }

  start() {
    if (this.running) return
    this.running = true
    window.addEventListener('resize',this.resizeHandler)
    window.addEventListener('orientationchange',this.resizeHandler)
    window.visualViewport?.addEventListener('resize',this.resizeHandler)
    window.addEventListener('keydown',this.keyHandler)
    window.addEventListener('keyup',this.keyHandler)
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.resizeHandler)
      this.resizeObserver.observe(this.canvas)
    }
    this.resize()
    this.raf = requestAnimationFrame(this.loop)
  }
  stop() {
    this.running = false
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize',this.resizeHandler)
    window.removeEventListener('orientationchange',this.resizeHandler)
    window.visualViewport?.removeEventListener('resize',this.resizeHandler)
    window.removeEventListener('keydown',this.keyHandler)
    window.removeEventListener('keyup',this.keyHandler)
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
  }
  setDebug(value:boolean) { this.debug=value }
  setEasyInput(value:boolean) { this.easy=value }
  setMode(value:'ai'|'local'|'training') { this.mode=value; this.restart() }
  setTouch(key:keyof Input, down:boolean) { this.input[key]=down; if(down)this.inputBuffer[key]=key==='left'||key==='right'||key==='up'||key==='down'?2:6 }
  restart() { this.wins=[0,0]; this.round=1; this.resetRound() }
  demoKO() { if (this.roundPhase==='fight') { this.p2.health=0; this.p2.setState('knockdown'); this.startFinish(0,'KO') } }

  private resetRound() {
    this.p1.reset(280,1)
    this.p2.reset(680,-1)
    clearInput(this.input)
    clearInput(this.p2Input)
    clearInput(this.frameInput)
    clearInput(this.p2FrameInput)
    for(const key of Object.keys(this.inputBuffer) as InputKey[]){this.inputBuffer[key]=0;this.p2InputBuffer[key]=0}
    this.time=99
    this.timerFrames=0
    this.roundPhase='fight'
    this.finishFrame=0
    this.roundIntroFrame=90
    this.last=0
  }
  private resize() {
    const dpr=Math.min(devicePixelRatio,2)
    const width=this.canvas.clientWidth || window.visualViewport?.width || innerWidth
    const height=this.canvas.clientHeight || window.visualViewport?.height || innerHeight
    const pixelWidth=Math.max(1,Math.round(width*dpr))
    const pixelHeight=Math.max(1,Math.round(height*dpr))
    if(this.canvas.width!==pixelWidth)this.canvas.width=pixelWidth
    if(this.canvas.height!==pixelHeight)this.canvas.height=pixelHeight
    this.c.imageSmoothingEnabled=true
  }
  private loop = (now:number) => {
    if (!this.running) return
    if(document.hidden){this.last=now;this.acc=0;this.render();this.raf=requestAnimationFrame(this.loop);return}
    if (!this.last) this.last=now
    this.acc += Math.min(100,now-this.last)
    this.last=now
    let steps=0
    while (this.acc>=STEP && steps++<5) { this.update(); this.acc-=STEP }
    this.render(this.acc/STEP)
    this.raf=requestAnimationFrame(this.loop)
  }

  private update() {
    this.ticks++
    if (this.screenShake>0) this.screenShake--
    if (this.hitFlash>0) this.hitFlash--
    if (this.roundPhase!=='fight') { this.updateFinish(); return }
    if(this.roundIntroFrame>0){this.roundIntroFrame--;for(const key of Object.keys(this.inputBuffer) as InputKey[]){this.inputBuffer[key]=0;this.p2InputBuffer[key]=0}return}
    this.p1.capturePrevious();this.p2.capturePrevious()
    this.timerFrames++
    if (this.timerFrames>=60) { this.timerFrames=0; this.time=Math.max(0,this.time-1) }
    if (this.time===0) {
      const winner=this.p1.health===this.p2.health ? -1 : this.p1.health>this.p2.health ? 0 : 1
      this.startFinish(winner,'TIME')
      return
    }
    this.updateAI()
    this.buildFrameInput(this.input,this.inputBuffer,this.frameInput)
    if(this.mode==='local')this.buildFrameInput(this.p2Input,this.p2InputBuffer,this.p2FrameInput)
    else Object.assign(this.p2FrameInput,this.p2Input)
    this.orientFighters()
    this.p1.update(this.frameInput,this.easy)
    this.p2.update(this.p2FrameInput,false)
    this.resolvePush()
    const p1Hit=this.p1.attack(this.p2)
    if (p1Hit) this.resolveHit(p1Hit,0)
    if (this.roundPhase==='fight') {
      const p2Hit=this.p2.attack(this.p1)
      if (p2Hit) this.resolveHit(p2Hit,1)
    }
  }

  private updateFinish() {
    this.finishFrame++
    this.roundPhase = this.finishFrame<=12 ? 'koFreeze' : this.finishFrame<=155 ? 'koBanner' : 'roundEnd'
    if (this.finishFrame>12&&this.roundWinner>=0) {
      const loser=this.roundWinner===0?this.p2:this.p1
      loser.capturePrevious()
      loser.stateFrame++
      loser.x+=loser.vx
      loser.vx*=.94
    }
    if (this.finishFrame<220) return
    const matchWon=this.roundWinner>=0 && this.wins[this.roundWinner]>=2
    if (matchWon) { this.wins=[0,0]; this.round=1 } else this.round++
    this.resetRound()
  }

  private startFinish(winner:number, reason:FinishReason) {
    if (this.roundPhase!=='fight') return
    this.roundWinner=winner
    this.finishReason=reason
    this.finishFrame=0
    this.roundPhase='koFreeze'
    this.screenShake=reason==='KO'?14:0
    if (winner>=0) this.wins[winner]++
    if(winner>=0){
      const loser=winner===0?this.p2:this.p1
      loser.move=null
      loser.setState('knockdown')
      loser.vx=(winner===0?1:-1)*8
    }else{this.p1.setState('idle');this.p2.setState('idle')}
  }

  private resolveHit(event:HitEvent, attacker:number) {
    this.hitX=event.x
    this.hitY=event.y
    this.hitFlash=event.blocked?5:event.heavy?11:8
    this.screenShake=event.blocked?2:event.heavy?9:5
    if (event.knockout) this.startFinish(attacker,'KO')
  }
  private orientFighters() {
    this.p1.face(this.p1.x<this.p2.x?1:-1)
    this.p2.face(this.p2.x<this.p1.x?1:-1)
  }
  private updateAI() {
    if (this.mode==='local') return
    clearInput(this.p2Input)
    if (this.mode==='training') { this.p2.setState('idle'); return }
    const distance=this.p1.x-this.p2.x
    this.p2Input[distance>95?'right':'left']=Math.abs(distance)>95
    if (Math.abs(distance)<92 && Math.random()<.075) this.p2Input[Math.random()>.52?'a':'b']=true
    if (Math.random()<.006) this.p2Input.up=true
  }
  private buildFrameInput(raw:Input,buffer:InputBuffer,target:Input){for(const key of Object.keys(raw) as InputKey[]){target[key]=raw[key]||buffer[key]>0;if(buffer[key]>0)buffer[key]--}}
  private resolvePush() {
    const a=this.p1.push,b=this.p2.push
    if (!overlap(a,b)||this.p1.y!==FLOOR||this.p2.y!==FLOOR) return
    const delta=(a.x+a.w/2)-(b.x+b.w/2)
    const shift=(a.w-Math.abs(delta))/2
    this.p1.x+=delta>0?shift:-shift
    this.p2.x+=delta>0?-shift:shift
  }

  private render(alpha=1) {
    const c=this.c
    const scale=Math.min(this.canvas.width/W,this.canvas.height/H)
    const baseX=(this.canvas.width-W*scale)/2
    const baseY=(this.canvas.height-H*scale)/2
    const shakeX=this.screenShake?Math.sin(this.ticks*2.7)*this.screenShake*.55:0
    const shakeY=this.screenShake?Math.cos(this.ticks*3.4)*this.screenShake*.28:0
    c.setTransform(1,0,0,1,0,0)
    c.fillStyle='#050612'
    c.fillRect(0,0,this.canvas.width,this.canvas.height)
    c.setTransform(scale,0,0,scale,baseX+shakeX*scale,baseY+shakeY*scale)
    if (this.stage.complete&&this.stage.naturalWidth) c.drawImage(this.stage,0,0,W,H)
    else { c.fillStyle='#18203a'; c.fillRect(0,0,W,H) }
    c.fillStyle='#0910219c'
    c.fillRect(0,0,W,H)
    this.drawHud(c)
    this.drawFighter(c,this.p1,0,alpha)
    this.drawFighter(c,this.p2,1,alpha)
    this.drawHitEffect(c)
    if (this.debug) this.drawDebug(c)
    this.drawRoundIntro(c)
    this.drawFinish(c)
  }

  private drawHud(c:CanvasRenderingContext2D) {
    c.fillStyle='#15172fdd';c.fillRect(24,20,355,26);c.fillRect(581,20,355,26)
    c.fillStyle='#48e4ff';c.fillRect(28,24,Math.max(0,this.p1.health*.347),18)
    c.fillStyle='#f05258';c.fillRect(928-this.p2.health*.347,24,this.p2.health*.347,18)
    c.fillStyle='#e5f4ff';c.font='italic 18px Impact';c.fillText('NOVA',28,18)
    c.textAlign='right';c.fillText('EMBER',932,18);c.textAlign='center'
    c.font='italic 38px Impact';c.fillStyle='#ffe5a1';c.fillText(String(this.time).padStart(2,'0'),480,48)
    c.font='16px Impact';c.fillText(`ROUND ${this.round}    ${'●'.repeat(this.wins[0])}  ${'●'.repeat(this.wins[1])}`,480,72)
    c.textAlign='left';this.meter(c,30,474,this.p1.meter,'#48e4ff');this.meter(c,750,474,this.p2.meter,'#f05258')
    if (this.debug) {
      c.font='12px monospace';c.fillStyle='#fff';c.fillText(`${this.p1.state} · ${this.p1.move?.id??'-'}`,30,510)
      c.textAlign='right';c.fillText(`${this.p2.state} · ${this.p2.move?.id??'-'}`,930,510);c.textAlign='left'
    }
  }
  private meter(c:CanvasRenderingContext2D,x:number,y:number,meter:number,color:string) {
    c.fillStyle='#12172bd9';c.fillRect(x,y,180,11);c.fillStyle=color;c.fillRect(x+2,y+2,Math.min(176,meter*1.76),7)
    c.fillStyle='#fff';c.font='10px Impact';c.fillText('POWER',x,y-3)
  }

  private drawFighter(c:CanvasRenderingContext2D,f:Fighter,row:number,alpha:number) {
    const attackPose=f.state==='attack'&&!!f.move&&f.moveFrame>=Math.max(1,f.move.startup-2)&&f.moveFrame<f.move.startup+f.move.active+Math.min(7,f.move.recovery)
    const art=(attackPose?this.actionArt:this.idleArt)[row]
    const shadowLift=Math.min(1,Math.max(0,(FLOOR-f.y)/180))
    const renderX=f.renderPreviousX+(f.x-f.renderPreviousX)*alpha,renderY=f.renderPreviousY+(f.y-f.renderPreviousY)*alpha
    c.save();c.translate(renderX,FLOOR+3);c.scale(1-shadowLift*.4,1);c.fillStyle=`rgba(0,0,0,${.42-shadowLift*.18})`;c.beginPath();c.ellipse(0,0,f.state==='knockdown'?62:43,8,0,0,Math.PI*2);c.fill();c.restore()

    const gait=f.walkPhase
    const walking=f.state==='walk'||f.state==='dash'
    const breathing=f.state==='idle'?Math.sin(this.ticks*.09+row)*1.4:0
    const bob=walking?Math.abs(Math.sin(gait))*5:breathing
    const sway=walking?Math.sin(gait)*.045:Math.sin(this.ticks*.065+row)*.01
    const stride=walking?Math.cos(gait)*.035:0
    let lean=walking?(f.state==='dash'?-.15:-.055)+sway:0
    let rotation=lean
    let scaleX=1+stride
    let scaleY=1-stride*.55
    let y=renderY+bob
    let localX=0
    if (f.state==='jump') { rotation=Math.max(-.18,Math.min(.18,f.vy*.012));scaleX=.97;scaleY=1.04 }
    if (f.state==='crouch') { scaleY=.82;y+=18 }
    if (f.state==='block'||f.state==='blockstun') rotation=.12
    if (f.state==='hitstun') { rotation=-.19;y+=Math.sin(f.stateFrame*.8)*2 }
    if (f.state==='wakeup') { scaleY=.78+Math.min(1,f.stateFrame/14)*.22;y+=14*(1-f.stateFrame/14) }
    if (f.state==='attack'&&f.move) {
      const total=f.move.startup+f.move.active+f.move.recovery
      const attackWave=Math.sin(Math.min(1,f.moveFrame/total)*Math.PI)
      localX=attackWave*(f.move.damage>=90?22:13)
      rotation=-attackWave*.055
      scaleX+=attackWave*.035
    }
    let visualFacing=f.facing
    if (f.state==='turn'&&f.stateFrame<3) visualFacing=f.turnFrom
    const turnSquash=f.state==='turn'?Math.max(.18,Math.abs(Math.cos(Math.min(1,f.stateFrame/6)*Math.PI))):1
    const rawDirection=row===0?visualFacing:-visualFacing

    c.save()
    c.translate(renderX+localX*visualFacing,y)
    c.scale(rawDirection*scaleX*turnSquash,scaleY)
    if (f.state==='knockdown') c.rotate(-visualFacing*Math.min(1.42,f.stateFrame*.075))
    else c.rotate(rotation)
    if (art.complete&&art.naturalWidth) {
      const targetHeight=attackPose?184:174
      const targetWidth=targetHeight*(art.naturalWidth/art.naturalHeight)
      c.drawImage(art,-targetWidth/2,-targetHeight,targetWidth,targetHeight)
      if (f.hitstop&&f.state==='hitstun') { c.globalCompositeOperation='screen';c.globalAlpha=.45;c.drawImage(art,-targetWidth/2,-targetHeight,targetWidth,targetHeight) }
    }
    c.restore()
    if (walking&&Math.sin(gait)>.82) { c.fillStyle='rgba(170,190,220,.13)';c.beginPath();c.ellipse(renderX-visualFacing*24,FLOOR,17,4,0,0,Math.PI*2);c.fill() }
  }

  private drawRoundIntro(c:CanvasRenderingContext2D){
    if(this.roundIntroFrame<=0||this.roundPhase!=='fight')return
    const text=this.roundIntroFrame>60?`ROUND ${this.round}`:this.roundIntroFrame>28?'READY':'GO!'
    const pulse=1+Math.sin(this.roundIntroFrame*.22)*.035
    c.save();c.translate(W/2,H/2-12);c.scale(pulse,pulse);c.textAlign='center';c.font=`italic ${text.startsWith('ROUND')?72:96}px Impact`;c.lineWidth=12;c.strokeStyle='#120814';c.strokeText(text,0,0);c.fillStyle=text==='GO!'?'#ffcc43':'#fff1b8';c.fillText(text,0,0);c.restore();c.textAlign='left'
  }

  private drawHitEffect(c:CanvasRenderingContext2D) {
    if (!this.hitFlash) return
    const size=20+this.hitFlash*3
    c.save();c.translate(this.hitX,this.hitY);c.globalCompositeOperation='screen'
    const gradient=c.createRadialGradient(0,0,2,0,0,size);gradient.addColorStop(0,'#fff');gradient.addColorStop(.25,'#ffe263');gradient.addColorStop(1,'rgba(255,63,42,0)')
    c.fillStyle=gradient;c.beginPath();c.arc(0,0,size,0,Math.PI*2);c.fill()
    c.strokeStyle='#fff2a8';c.lineWidth=3
    for(let i=0;i<8;i++){const angle=i*Math.PI/4+this.ticks*.08;c.beginPath();c.moveTo(Math.cos(angle)*10,Math.sin(angle)*10);c.lineTo(Math.cos(angle)*size*1.5,Math.sin(angle)*size*1.5);c.stroke()}
    c.restore()
  }

  private drawFinish(c:CanvasRenderingContext2D) {
    if (this.roundPhase==='fight') return
    if (this.finishFrame<10) { c.fillStyle=`rgba(255,255,255,${(10-this.finishFrame)/12})`;c.fillRect(0,0,W,H) }
    if (this.finishFrame<13) return
    c.fillStyle='rgba(3,4,12,.28)';c.fillRect(0,0,W,H)
    const entry=Math.min(1,(this.finishFrame-12)/18)
    const scale=1+(1-entry)*.85+Math.sin(entry*Math.PI)*.16
    const alpha=Math.min(1,(this.finishFrame-12)/8)
    c.save();c.translate(W/2,H/2-12);c.scale(scale,scale);c.globalAlpha=alpha
    if (this.finishReason==='KO') {
      if(this.koArt.complete&&this.koArt.naturalWidth){const height=190,width=height*(this.koArt.naturalWidth/this.koArt.naturalHeight);c.drawImage(this.koArt,-width/2,-height/2,width,height)}
      else{c.textAlign='center';c.font='italic 112px Impact';c.lineWidth=14;c.strokeStyle='#120814';c.strokeText('K.O.',0,30);c.fillStyle='#ffb92e';c.fillText('K.O.',0,30)}
    } else {
      c.textAlign='center';c.font='italic 96px Impact';c.lineWidth=12;c.strokeStyle='#120814';c.strokeText('TIME OVER',0,20);c.fillStyle='#ffce42';c.fillText('TIME OVER',0,20)
    }
    c.restore()
    if (this.finishFrame>85) {
      const matchWinner=this.roundWinner>=0&&this.wins[this.roundWinner]>=2
      c.textAlign='center';c.font='italic 24px Impact';c.fillStyle='#fff4c5';c.shadowColor='#000';c.shadowBlur=8
      c.fillText(this.roundWinner<0?'DRAW':`${this.roundWinner===0?'NOVA':'EMBER'}  ${matchWinner?'MATCH WINNER':'ROUND WINNER'}`,W/2,390)
      c.shadowBlur=0;c.textAlign='left'
    }
  }

  private drawDebug(c:CanvasRenderingContext2D) {
    this.box(c,this.p1.push,'#fff');this.box(c,this.p2.push,'#fff');this.box(c,this.p1.hurt(),'#27e8ff');this.box(c,this.p2.hurt(),'#27e8ff')
    const h1=this.p1.hit(),h2=this.p2.hit();if(h1)this.box(c,h1,'#ff355c');if(h2)this.box(c,h2,'#ff355c')
  }
  private box(c:CanvasRenderingContext2D,b:Box,color:string) { c.strokeStyle=color;c.lineWidth=1;c.strokeRect(b.x,b.y,b.w,b.h) }
  private onKey(event:KeyboardEvent) {
    if (event.key==='0'&&event.type==='keydown') { this.demoKO(); return }
    const map:Record<string,[Input,InputKey]>={a:[this.input,'left'],d:[this.input,'right'],w:[this.input,'up'],s:[this.input,'down'],j:[this.input,'a'],k:[this.input,'b'],l:[this.input,'c'],i:[this.input,'d'],ArrowLeft:[this.p2Input,'left'],ArrowRight:[this.p2Input,'right'],ArrowUp:[this.p2Input,'up'],ArrowDown:[this.p2Input,'down'],'1':[this.p2Input,'a'],'2':[this.p2Input,'b'],'3':[this.p2Input,'c'],'4':[this.p2Input,'d']}
    const match=map[event.key]
    if (!match) return
    event.preventDefault()
    match[0][match[1]]=event.type==='keydown'
    if(event.type==='keydown'){
      const buffer=match[0]===this.input?this.inputBuffer:this.p2InputBuffer
      buffer[match[1]]=match[1]==='left'||match[1]==='right'||match[1]==='up'||match[1]==='down'?2:6
    }
  }
}
