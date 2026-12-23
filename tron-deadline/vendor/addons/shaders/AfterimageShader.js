/**
 * Lightweight afterimage / motion trail (three.js style).
 */
const AfterimageShader = {
  name: 'AfterimageShader',
  uniforms: {
    damp: { value: 0.96 },
    tOld: { value: null },
    tNew: { value: null },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tOld;
    uniform sampler2D tNew;
    uniform float damp;
    varying vec2 vUv;
    void main() {
      vec4 newTex = texture2D(tNew, vUv);
      vec4 oldTex = texture2D(tOld, vUv);
      gl_FragColor = mix(newTex, max(oldTex * damp, newTex), 0.55);
    }
  `,
};

export { AfterimageShader };
