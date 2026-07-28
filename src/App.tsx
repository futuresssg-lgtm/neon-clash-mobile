import { useEffect, useRef, useState } from 'react'
import { FightGame } from './game/FightGame'
import './App.css'

type Key = 'left' | 'right' | 'up' | 'down' | 'a' | 'b' | 'c' | 'd'

const labels: Array<[Key, string]> = [['a','A'],['b','B'],['c','C'],['d','D']]

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const game = useRef<FightGame | null>(null)
  const [debug, setDebug] = useState(false)
  const [easy, setEasy] = useState(false)
  const [mode, setMode] = useState<'ai' | 'local' | 'training'>('ai')

  useEffect(() => {
    if (!canvas.current) return
    const instance = new FightGame(canvas.current)
    game.current = instance
    instance.start()
    return () => instance.stop()
  }, [])
  useEffect(() => { game.current?.setDebug(debug) }, [debug])
  useEffect(() => { game.current?.setEasyInput(easy) }, [easy])
  useEffect(() => { game.current?.setMode(mode) }, [mode])

  const press = (key: Key, down: boolean) => (event: React.PointerEvent) => {
    event.preventDefault()
    if (down) event.currentTarget.setPointerCapture(event.pointerId)
    else if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    game.current?.setTouch(key, down)
  }
  const roll = (down: boolean) => (event: React.PointerEvent) => {
    event.preventDefault()
    if (down) event.currentTarget.setPointerCapture(event.pointerId)
    game.current?.setTouch('a', down); game.current?.setTouch('b', down)
  }
  return <main className="arcade-shell">
    <canvas ref={canvas} className="fight-canvas" aria-label="Neon Clash 原创格斗游戏画面" />
    <div className="orientation-hint"><span>↻</span><strong>竖屏也可操作</strong><small>横屏体验更佳</small></div>
    <div className="top-tools">
      <button onClick={() => setMode(mode === 'ai' ? 'local' : mode === 'local' ? 'training' : 'ai')}>{mode === 'ai' ? 'AI 对战' : mode === 'local' ? '本地双人' : '训练模式'}</button>
      <button className={easy ? 'selected' : ''} onClick={() => setEasy(!easy)}>简易输入</button>
      <button className={debug ? 'selected' : ''} onClick={() => setDebug(!debug)}>碰撞框</button>
      <button onClick={() => game.current?.restart()}>重新开局</button>
    </div>
    <div className="touch-layer" aria-label="触屏控制器">
      <section className="stick">
        <button className="dir up" {...pointer('up', press)}>▲</button><button className="dir left" {...pointer('left', press)}>◀</button>
        <button className="dir right" {...pointer('right', press)}>▶</button><button className="dir down" {...pointer('down', press)}>▼</button>
      </section>
      <section className="attack">
        {labels.map(([key, text]) => <button key={key} className={'attack-key ' + key} {...pointer(key, press)}>{text}</button>)}
        <button className="combo" onPointerDown={roll(true)} onPointerUp={roll(false)} onPointerCancel={roll(false)} onPointerLeave={roll(false)}>AB<br/>ROLL</button>
      </section>
    </div>
    <p className="help">键盘：P1 WASD + J/K/L/I　P2 方向键 + 1/2/3/4　|　横屏体验最佳</p>
  </main>
}

function pointer(key: Key, press: (key: Key, down: boolean) => (event: React.PointerEvent) => void) {
  return { onPointerDown: press(key, true), onPointerUp: press(key, false), onPointerCancel: press(key, false), onPointerLeave: press(key, false) }
}
