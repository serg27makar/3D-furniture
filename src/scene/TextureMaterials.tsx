import { useEffect, useMemo } from 'react'
import { useTexture } from '@react-three/drei'
import { RepeatWrapping, SRGBColorSpace } from 'three'
import type { MaterialTexture } from '../domain/types'
import { faceTextureRepeats } from './textureMapping'

export function TextureMaterials({ source, texture, size, emissive, emissiveIntensity }: {
  source: string
  texture: MaterialTexture
  size: [number, number, number]
  emissive: string
  emissiveIntensity: number
}) {
  const loaded = useTexture(source)
  const [width, height, depth] = size
  const maps = useMemo(() => {
    const repeats = faceTextureRepeats({ width, height, depth }, texture.tileMm)
    return repeats.map(([u, v]) => {
      const map = loaded.clone()
      map.wrapS = RepeatWrapping
      map.wrapT = RepeatWrapping
      map.colorSpace = SRGBColorSpace
      map.repeat.set(u, v)
      map.needsUpdate = true
      return map
    })
  }, [loaded, width, height, depth, texture.tileMm])
  useEffect(() => () => maps.forEach((map) => map.dispose()), [maps])
  return maps.map((map, index) => <meshStandardMaterial key={index} attach={`material-${index}`}
    color="#ffffff" map={map} emissive={emissive} emissiveIntensity={emissiveIntensity} />)
}
