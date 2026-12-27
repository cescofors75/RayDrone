# Convergence Lab · modelo y pruebas

Para una apertura entera A ≥ 1, el objetivo discreto asigna A − |k| posiciones
a cada desplazamiento k entre 1−A y A−1, de un total de A² posiciones.
La búsqueda binaria encuentra el primer acumulado estrictamente mayor que
floor(u A²), limitado a A²−1. Conserva el orden de los estratos y de los
puntos QMC. El Lab en Rust mantiene la coordenada en f64.

Redondear el cuantil continuo, como se hacía antes, quita 1/(4A²) de masa
al centro y añade 1/(8A²) a cada extremo. Con ventana w y amplitudes L, C y R
en −A, 0 y A, el sesgo ideal era w (L − 2C + R)/(8A²). El nuevo muestreo
elimina esa discrepancia. La precisión finita y la discretización del generador
siguen afectando al resultado.

La métrica del CSV es ahora pooled-rmse. Se promedian los cuadrados de los
errores RMS de las tiradas y después se toma la raíz. Los CSV anteriores
promediaban directamente los RMS y usaban otro muestreo. Las curvas de ambas
versiones no son directamente comparables.

## Verificación del modelo

Lean 4.36.0 y Mathlib verifican diez identidades sobre las masas, el sesgo,
la normalización, el peso de importancia, el error cuadrático y los rebotes
finitos. El modelo presupone la fórmula de la cola triangular y los momentos
de la suma. Los teoremas no certifican el generador, el código ni la aritmética
de coma flotante. El archivo lista los axiomas de cada declaración.

```sh
cd formal
lake update
lake exe cache get
lake env lean -DwarningAsError=true RayDrone.lean
```

## Pruebas de la implementación

Desde la raíz del repositorio, con Rust y Node.js.

```sh
bash wasm/build.sh
node formal/check.cjs
```

Las pruebas compilan los scripts de ambas páginas y ejecutan el estimador
clásico de JavaScript, el módulo WASM y el Worker. Incluyen impulsos, extremos de la CDF, repetición con semilla fija
y comparación del RMS agrupado. Para probar solo las páginas se puede pasar
`--js-only`. Para comprobar las tres referencias de audio de 0.3.1, ejecutar
`node formal/compare.cjs`. Un argumento adicional con la ruta del WASM de
distribución exige una salida idéntica en los tres modos.

Para el contraste histórico, `node formal/compare.cjs --baseline-030 ruta/a/0.3.0.wasm`
valida cada versión frente a sus propias huellas y muestra la diferencia de nivel.
El cursor de 64 bits corrige la velocidad de lectura y cambia la fase de los granos.
Con la misma señal de prueba y semilla, el nivel RMS cambia −0,014 dB en aleatorio,
+1,448 dB en QMC y +0,012 dB en estratificado. Son diferencias de esta prueba
de un segundo. Las demás escenas pueden variar de otra forma.
