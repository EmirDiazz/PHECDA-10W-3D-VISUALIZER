# Phecda 3D · Taller de termos

Diseñá un termo en 3D y simulá el recorrido del láser en tu navegador. Para controlar una ELEGOO Phecda de 10 W necesitás además un adaptador local compatible.

## Probar el editor sin máquina

Descargá y descomprimí el proyecto o cloná el repositorio. Abrí `index.html` con un navegador moderno, sin mover los demás archivos. No hace falta instalar Node.js, conectarse a una red ni iniciar el servidor. Podés diseñar, simular el recorrido y descargar tus proyectos, la ficha y el PNG.

## Usar el taller en red

Necesitás Node.js 22 o posterior. No hay paquetes de npm que instalar. Ejecutá `node taller.mjs` y abrí `http://127.0.0.1:8787/`. En Windows también podés hacer doble clic en `Iniciar Phecda.cmd`. Dejá la consola abierta. **El servidor comparte el taller automáticamente en las redes locales compatibles.** Si querés trabajar solo en este equipo, abrí `index.html` directamente.

Para grabar o practicar con los controles de la máquina, el taller busca el adaptador `phecda-laser` en `.dsh/mcp/phecda-laser/` dentro de la carpeta personal de quien ejecuta Node.js. El adaptador no viene en el repositorio. Necesita `server.mjs` con `PhecdaController` y `esp3d.mjs` con `Esp3dClient`. Usá solo una instalación de confianza. Sin el adaptador, el servidor ofrece el editor y los proyectos compartidos, sin control físico ni panel de práctica.

1. Para grabar, conectá la PC a la red wifi que emite tu Phecda. El taller reserva la subred `192.168.4.0/24` para la máquina. Para usarlo también desde otros equipos, conectá la PC al router por cable o con un segundo adaptador wifi.
2. Para practicar sin conexión a la máquina, ejecutá `node taller.mjs --practica` y abrí `http://127.0.0.1:8797/`.
3. Desde otro equipo conectado al mismo router, escaneá el QR de **Conexión** en la PC o escribí la dirección que muestra la consola. En modo normal también podés probar `http://phecda.local/` si tu equipo reconoce el nombre y el puerto 80 está disponible.

| Archivo | Para qué sirve |
| --- | --- |
| `Iniciar Phecda.cmd` | Abre el taller en esta PC y en toda la casa. |
| `Detener Phecda.cmd` | Lo cierra. No hace nada si hay un trabajo en marcha. También cierra versiones anteriores, pero de ellas no puede saber si están trabajando: mirá la máquina antes. |
| `Practicar sin maquina.cmd` | Todo igual, con una Phecda simulada que va 8 veces más rápido. No mueve ni enciende nada. |
| `Iniciar con Windows.cmd` | Activa el inicio automático. Ejecutado otra vez, lo desactiva. |

## Acceso y privacidad

El taller detecta direcciones IPv4 privadas y vuelve a compartir el servicio si cambia la dirección de la PC. Excluye la subred de la máquina y algunos adaptadores virtuales por nombre. Una dirección privada no garantiza que la red sea de confianza. No lo inicies en una wifi pública.

- **Sin código:** abrir el editor, diseñar, simular y ver si la máquina está trabajando.
- **Con código de acceso desde otro equipo:** mover, grabar, encender el láser y usar los proyectos guardados en la PC. En la propia PC no se pide código. El taller genera uno al iniciar por primera vez y lo guarda en `acceso-red.txt`. Para cambiarlo, cerrá el taller, quitá ese archivo y volvé a iniciar. Si definís `PHECDA_ACCESS_CODE` en el entorno local con 6 a 40 letras ASCII, números o guiones, ese valor tiene prioridad.

**Quien tenga el código o el QR puede encender el láser.** Ambos aparecen en la consola y en **Conexión** en la PC. No publiques capturas donde se vean. La conexión usa HTTP sin cifrado. No desactives el firewall ni reenvíes puertos a Internet.

Los borradores quedan en cada navegador. Si elegís recordar el código, el navegador también lo conserva. La práctica y el taller normal comparten la carpeta `proyectos/` y el código de acceso. Los archivos de proyecto pueden incluir textos, imágenes y fotos de referencia.

Para compartir el código fuente usá Git, no comprimas la carpeta de trabajo completa. `.gitignore` solo admite una lista de archivos del programa, documentación y pruebas. Revisá cualquier archivo nuevo antes de añadirlo a esa lista. Comprobá el contenido con `git diff --cached` y no uses `git add -f` para incluir datos locales.

Si el celular no abre la página: revisá que no esté en la wifi de la Phecda ni en la de invitados, que el router no aísle clientes y que el firewall de Windows permita Node.js. Si la PC se suspende, el taller se corta.

## Proyectos

El diseño en curso se guarda solo en cada navegador. En **Proyectos** podés guardarlo con nombre en la PC (carpeta `proyectos`) para abrirlo desde cualquier equipo, o descargarlo como archivo. Lo que borrás pasa a `proyectos/papelera`. También podés soltar una imagen o un proyecto sobre la página.

- **Buscar por nombre** filtra tanto los proyectos como las copias, sin distinguir mayúsculas ni tildes.
- Si el nombre ya existe, antes de **Reemplazar** ves qué medidas principales, paso de fila, pasadas y potencia anotada cambian. No compara imágenes, textos ni todos los ajustes. Si otro equipo cambia el archivo mientras decidís, el taller cancela el reemplazo.
- **Recuperar borrados y versiones anteriores** muestra la papelera y la última versión distinta reemplazada por nombre (`proyectos/anteriores`). Recuperar guarda el proyecto en la PC, con el sufijo «(copia)» si hace falta. No modifica el diseño abierto ni quita el respaldo. Para conservar más versiones, guardalas con nombres diferentes.

Si el aviso «Otro taller está guardando» persiste tras un cierre inesperado, verificá que no haya trabajos en marcha, cerrá ambos talleres (real y práctica) y renombrá `proyectos/.guardando` sin borrar su contenido. Volvé a iniciar el taller.

## Grabar

**Ante peligro, usá el interruptor físico.** «Parar» viaja por wifi, no corta la alimentación y puede fallar o llegar tarde.

1. Cerrá otros programas que controlen la Phecda y no uses su pantalla a la vez. El taller no puede bloquear otros controles.
2. Abrí **Grabar**. Si falta alguna medida o la pieza no se admite, la lista indica qué corregir.
3. En **Mover**, llevá el cabezal a la esquina del marco. Donde quede empieza el recorrido: no hay búsqueda automática de origen. X va de boca a base e Y hace girar el rodillo. Fijar el origen pone a cero X e Y de trabajo, sin cambiar Z ni la posición física. Si pedís el punto donde ya está, no se envía movimiento.
4. Medí el avance de la superficie por cada 10 mm de Y. La pantalla explica cómo. No uses valores de ejemplo.
5. Probá sin láser, a 600, 1200 o 2400 mm/min. A más velocidad, la pieza puede patinar.

   | Prueba | Qué recorre |
   | --- | --- |
   | Mesa vacía | Un cuadrado de 10 × 10 mm. |
   | Toda el área de la mesa | Los 400 × 400 mm menos el margen que elijas, y el medio cada 50 mm si querés. Sin pieza ni rodillo. |
   | Contorno del diseño | El borde del marco. |
   | Todo el termo | De boca a base y todo el giro que permite la manija. |
   | Recorrido completo | Todas las filas o todas las líneas. Es la única que habilita el grabado. |

   La Phecda no tiene fines de carrera (`$22=0`): cree que X 0, Y 0 es donde estaba el cabezal al encenderla. Si no era la esquina, «Toda el área» golpea contra el tope.
6. Elegí potencia y avance ya probados en ese material, confirmá la lista y escribí la frase. Tenés cinco minutos desde la prueba, y la revisión vence a los dos.

**Pausar** termina la fila o el trazo, apaga el láser y espera; «Seguir» continúa. También podés pedir descansos automáticos para enfriar el láser. Durante la pausa no toques la pieza.

Si un trabajo se corta, el taller recuerda la fila aproximada. Volvé a poner el cabezal en la misma esquina, marcá «Hacer solo algunas filas» (o trazos) y empezá desde ahí. La exactitud depende de que ubiques bien esa esquina.

Al terminar un grabado podés guardar la potencia y la velocidad con un nombre. Quedan en `proyectos/valores.json` y sirven para todos los equipos.

El trabajo se detiene si la pestaña que lo inició se cierra, se oculta o pierde la red. En un celular eso pasa al bloquearse la pantalla, así que los trabajos largos conviene iniciarlos desde la PC. La duración que se muestra es un mínimo: no incluye aceleraciones. Incluye lo que tarda la placa en confirmar: contesta cada medio segundo, por eso las órdenes se mandan abreviadas y en tandas de hasta 200 bytes. Los diseños con muchos puntos chicos pueden avanzar más lento que la velocidad pedida.

**Después de una parada** el puesto queda bloqueado. Apagá la Phecda, revisala, encendela y elegí «Habilitar otra vez». Solo se habilita si se detectó un corte del enlace después del bloqueo y la máquina está en reposo con el láser apagado.

**Láser manual** enciende el láser de verdad al 5, 25, 50 o 100 %. Se apaga solo a los 15 segundos, al cerrar u ocultar la ventana, o con «Apagar el láser ahora».

Se admiten cilindros y termos que se angostan cerca de la base, sin tapa ni relieves. Con manija, solo si todo el recorrido queda en la zona libre calculada. «No grabar» elimina marcas, no esquiva obstáculos. Los límites numéricos (X e Y de 0 a 400 mm, Z hasta el `$132` de GRBL) no detectan choques. El taller no cambia ajustes de GRBL.

## Diseñar

1. Medí el alto del cuerpo sin tapa, los diámetros exteriores de boca y base y la altura adicional de la tapa. Para cilindros, usá el mismo diámetro en ambos campos. La foto de referencia no determina medidas automáticamente.
2. Elegí texto, imagen, ambos o una figura. La imagen se ajusta dentro del marco sin estirarse. Para personalizarla, ajustá umbral, negativo, brillo (−100 a 100), contraste (0 a 200 %), rotación (−180° a 180°) y zoom (50 a 200 %). El zoom mayor al 100 % recorta lo que queda fuera del marco. También podés espejar el diseño. Se admiten PNG, JPG, WebP, SVG, BMP y GIF de hasta 8 MB y 32 megapíxeles cada uno.

   Una imagen se convierte de tres formas: blanco y negro, para logos; puntos, para fotos a una sola potencia; y grises, con ocho potencias entre la mínima y la máxima. Los puntos y los grises necesitan muchas órdenes: el máximo es 30 000 por trabajo y Recorrido muestra cuántas lleva el diseño. «Solo el contorno» vacía textos, figuras y logos. «Prueba de potencia y velocidad» graba una cuadrícula con sus números para elegir valores. La marca es un color de previsualización, no una promesa de acabado.
3. Ajustá el arco, el alto y la distancia desde la boca. También podés escribir el ancho central en milímetros y aplicar; «Ajustar también el alto en proporción» conserva la proporción. En los termos escalonados, Posición muestra la separación a la lente al inicio, centro y fin del marco y permite pasar el marco a la parte pareja si cabe. En Plano, el borde superior es la boca; si el diseño cruza la unión aparece partido entre los extremos. En Plano también podés arrastrar el diseño o moverlo con las flechas. En Termo, arrastrá para girar. En Máquina, elegí el ángulo o acercate al rodillo. Encuadrar restablece la cámara.
4. Revisá el montaje. La altura de los ejes se mide desde el plano de apoyo. La separación se mide entre centros. La luz se mide a la cara inferior del pórtico con los elevadores ya instalados. El campo de lente representa una separación introducida, no un ajuste automático de foco. El modelo usa una referencia ilustrativa si faltan mediciones. La altura del cuerpo se calcula por tangencia usando el radio mayor, ejes paralelos y sin inclinación. No comprueba interferencias con la tapa ni los soportes.
5. Simulá o arrastrá el avance. La animación comprime cada pasada en 10 segundos y representa un barrido alternado. La estimación teórica usa el ancho del arco en la zona de apoyo del termo escalonado o el arco central en los demás casos, por la cantidad de filas y pasadas, dividido por la velocidad de superficie del rodillo. No incluye aceleraciones, deslizamiento, tiempos de reposicionamiento ni correcciones por conicidad. La potencia es un apunte, no una recomendación.
6. El archivo del proyecto incluye las imágenes, incluso la referencia. Descargar ficha crea un resumen. Exportar diseño PNG produce una vuelta completa en negro sobre transparencia, a 8 píxeles por mm, sin fondo, rejilla ni simulación; usá las dimensiones de la ficha al importarlo. Con el taller abierto, Exportar también genera el G-code del recorrido para LaserGRBL.

## Termos que se angostan abajo

Si el termo es parejo arriba y se achica cerca de la base, marcá «Es parejo arriba y se angosta cerca de la base» en Pieza. Indicá hasta dónde es parejo y desde dónde ya es angosto, midiendo desde la boca. La parte pareja debe superar la mitad del cuerpo por al menos 10 mm. Medí ahí el avance del rodillo. El taller calcula el giro con ese diámetro, incluso si el diseño llega a la parte angosta. La marca se estrecha donde baja el diámetro.

En **Grabar**, la revisión muestra cuánto aumenta la distancia a la lente respecto de la parte pareja. El eje Z no compensa ese cambio. No inicies si no podés verificar el foco en todo el diseño, si la pieza se inclina o si la abrazadera toca los rodillos, el cabezal o la zona de marcado. El taller pide confirmar estas condiciones antes de la prueba y del grabado. En esos montajes no se exporta G-code directo.

## Grabar siguiendo líneas

En Diseño, «Cómo grabarlo» elige el recorrido:

| Opción | Qué hace |
| --- | --- |
| Por filas | Barre el marco y rellena las figuras. Es la única que sirve para fotos en puntos o grises. |
| Siguiendo las líneas | Graba solo el borde. Si la imagen es un SVG hecho de líneas, usa las originales, no una copia en píxeles. |
| Por el centro del trazo | Reduce cada trazo a una línea. Sirve para letras y dibujos finos; en figuras gruesas deforma las esquinas. |

Un SVG con texto, recortes o imágenes incrustadas no se puede leer línea por línea: el taller lo avisa y sigue el borde de lo que se ve. Para conservar las líneas, convertí el texto en trazos antes de exportarlo.

**Archivos G-code.** Elegí «Archivo G-code» en Contenido o soltá un `.nc` o `.gcode` de hasta 4 MB sobre la página. Se leen los tramos con el láser encendido (G1, G2 y G3 con M3 o M4 y S mayor que cero), en milímetros o pulgadas, y se conserva el orden y la proporción entre potencias. **No se ejecuta el archivo:** el taller arma su propio recorrido sobre el termo. La potencia máxima, la velocidad y las pasadas son las que elijas al grabar. Los movimientos en Z y otras órdenes se ignoran y se avisa. «Usar el tamaño del archivo» pone el marco a escala real; si no, el dibujo se acomoda sin deformarse. Lo que exporta este taller se vuelve a abrir en su posición.

La X del archivo va a lo ancho del termo y la Y hacia la boca. Si sale acostado, usá los botones de girar.

La velocidad se reparte entre los dos ejes para que sea pareja sobre la superficie. Eso depende del avance medido del rodillo: si está mal, los círculos salen ovalados. El máximo es de 30 000 puntos y 30 000 órdenes.

## Manija, relieves y recorrido

Con manija, el taller calcula cuánto puede girar el termo antes de que toque un rodillo, la mesa, la viga o el cabezal, dejando el aire que indiques. El Plano raya en rojo lo que no se puede grabar, la vista **Corte** muestra el contacto y la simulación se detiene ahí. «Acomodar el diseño» lo corre a la zona libre y «Usar toda el área del termo» arma el marco más grande posible.

El cálculo usa un corte transversal con tus medidas, la manija como un bloque recto y la pieza centrada sobre los rodillos. No conoce los soportes, el motor, los cables ni una manija curva. Girá siempre el termo a mano antes de iniciar.

Activá «Tiene manija» para indicar su alto exterior, distancia desde la boca, saliente radial, ancho, espesor y color. La manija se representa como una U rígida. A 0° mira hacia el frente y a 90° queda a la derecha, con el giro inicial en cero. El giro inicial se usa para la vista en reposo. La simulación empieza directamente en el arco del diseño; no representa el movimiento para llegar ahí.

Agregá hasta 12 zonas. Una depresión reduce el radio local y una elevación lo aumenta. Indicá el comienzo desde la boca, alto, centro angular, arco y profundidad o saliente. Usá 360° para un anillo. Los relieves no pueden superponerse. «No grabar» reserva un sector sin cambiar el radio. Para colocar una zona, el diseño o la manija, elegí «Ubicar en el plano» y tocá el centro deseado. También podés escribir las medidas exactas. Esc cancela la colocación.

El plano muestra en ámbar la superficie excluida y su margen, incluida la franja de la manija. El PNG omite esas zonas. El barrido sigue pasando por allí **sin marca**: no eleva el cabezal, no evita colisiones ni garantiza que la pieza pueda girar. La altura envolvente es orientativa. El apoyo se calcula sobre el cuerpo liso, sin modelar cómo cambian los puntos de contacto. Una manija puede impedir el uso de rodillos.

Iniciá «Simular recorrido» desde Plano para ver la fila y el punto actuales sobre el diseño final. Desde Termo se abre la vista del rodillo. Podés alternar las vistas sin perder el avance. La posición indica fila, distancia desde la boca, ángulo y si marca, se traslada o atraviesa una exclusión. Los botones de fila detienen el avance en el centro de una fila. A 1× cada pasada dura 10 segundos; la velocidad de reproducción no cambia la estimación. Potencia cero representa un ensayo sin marca. Los proyectos nuevos son versión 8. Los de versión 3 a 7 se abren completando los ajustes nuevos con sus valores neutros.

## Exactitud

La envolvente nominal de fábrica es 673 × 660 × 190 mm y el área útil es 400 × 400 mm. La ubicación de esa área, panel, rieles, cabezal, portacables, patas, rodillo y tapa son esquemáticos. Los valores iniciales son ejemplos. El diámetro se interpola linealmente entre los extremos: para un cono, el plano representa la circunferencia al centro del diseño, no el desarrollo cónico compensado. Las cifras del marco no son necesariamente el tamaño de la tinta visible. Los conos y los relieves se pueden simular, pero no se admiten en el control físico.

## Comparado con LaserGRBL

El taller cubre importar imágenes, tramado, grises, contorno, tabla de potencia y velocidad, pasadas, un solo sentido, descansos, pausa, reanudar desde una fila o trazo, trazado por el borde o por la línea central, líneas de SVG, abrir y exportar G-code, valores por material, recorrido del área, puntos guardados y registro.

No incluye piezas planas, corregir potencia o velocidad durante el trabajo, órdenes escritas a mano, botones propios ni cambiar ajustes de GRBL. Para eso, usá LaserGRBL con el taller cerrado.

## Archivos del proyecto

- `taller.mjs` arranca todo: red, código, QR y consola. `puesto.mjs` atiende las páginas y las órdenes. `red.mjs` detecta redes y anuncia `phecda.local`. `almacen.mjs` guarda proyectos.
- `control.mjs` supervisa la máquina y `trayecto.mjs` calcula el recorrido. `practica.mjs` es la Phecda simulada.
- `editor.js`, `escena.js`, `trazos.js`, `vectores.js` y `medidas.js` forman el editor. `trazos.js` convierte imágenes, `vectores.js` lee SVG y G-code y traza líneas, y `medidas.js` calcula medidas y choques. `red.js` y `operador.js` se agregan cuando lo sirve la PC.

## Pruebas

Desde la raíz, con Node.js 22 o posterior:

```sh
node --test pruebas.test.cjs control.test.mjs taller.test.mjs mejoras.test.mjs vectores.test.mjs
```

Las pruebas usan datos temporales y una máquina simulada. Si no instalaste el adaptador, Node marca como omitidas las pruebas que necesitan su controlador. El resto se ejecuta igual. Usá los nombres explícitos para no ejecutar también copias de pruebas guardadas en otras carpetas locales.
