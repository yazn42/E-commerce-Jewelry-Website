import { useEffect, useState } from 'react'

function ClickAnimation() {
  const [clicks, setClicks] = useState([])

  useEffect(() => {
    const handleClick = (event) => {
      const id = Date.now()

      setClicks((previousClicks) => [
        ...previousClicks,
        { id, x: event.clientX, y: event.clientY },
      ])

      setTimeout(() => {
        setClicks((previousClicks) => previousClicks.filter((click) => click.id !== id))
      }, 500)
    }

    document.addEventListener('click', handleClick)

    return () => {
      document.removeEventListener('click', handleClick)
    }
  }, [])

  return (
    <>
      {clicks.map((click) => (
        <span
          key={click.id}
          className="click-effect"
          style={{
            left: click.x,
            top: click.y,
          }}
        />
      ))}
    </>
  )
}

export default ClickAnimation
