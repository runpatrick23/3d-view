export type Lang = 'en' | 'es';

const en = {
  'app.title': 'Avatar 3D',
  'meta.sample': 'Sample figure',
  'meta.local': 'Local file',
  'meta.new': 'New scan',
  'scene.label': 'Three-dimensional figure. Drag to turn it, pinch to zoom.',
  'bar.capture': 'New scan',
  'bar.info': 'About and options',
  'hint.touch': 'Drag to turn · Pinch to zoom · Double tap for detail',
  'hint.mouse': 'Drag to turn · Scroll to zoom · Double click for detail',
  'dial.label': 'Viewing angle',
  'dial.caption': 'Angle',
  'view.label': 'View',
  'view.full': 'Full',
  'view.face': 'Face',
  'finish.label': 'Finish',
  'finish.colour': 'Colour',
  'finish.figurine': 'Figurine',
  'spin.label': 'Turn automatically',
  'loader.loading': 'Loading scan',
  'loader.preparing': 'Preparing',
  'fault.title': 'The scan could not be opened',
  'fault.network': 'Check the connection and try again.',
  'fault.missing': 'This link does not match a scan.',
  'fault.file': 'That file is not a scan this viewer can read. Use a .glb file.',
  'fault.webgl': 'This browser cannot draw 3D graphics. Try a current version of Safari or Chrome.',
  'fault.retry': 'Try again',
  'fault.sample': 'Open the sample',
  'info.title': 'About this proof',
  'info.lead':
    'One scanned figure, opened on a phone, to turn and inspect the way a visitor would. No app to install and nothing to sign in to.',
  'info.sampleNote':
    'The figure shown is a stand-in made for this proof. A scan of a real person replaces it without any change to the viewer.',
  'info.photoNote':
    'This figure was made from a single photo of a model. The sides and the back are estimated, and the face is softer than a real scan would be.',
  'info.phoneNote':
    'This figure was built on this device from your photo. The front is the photo itself. The depth is estimated, and the back is filled in unless a back photo was taken.',
  'info.spec.figure': 'Figure',
  'info.spec.triangles': 'Triangles',
  'info.spec.size': 'File size',
  'info.spec.format': 'Format',
  'info.spec.formatValue': 'glTF binary (.glb)',
  'info.move.title': 'Moving around',
  'info.move.turn': 'Turn',
  'info.move.turnHow': 'Drag, or slide the angle scale',
  'info.move.zoom': 'Zoom',
  'info.move.zoomHow': 'Pinch, or double tap a detail',
  'info.move.pan': 'Shift',
  'info.move.panHow': 'Drag with two fingers',
  'info.install.title': 'Keep it on the home screen',
  'info.install.ios': 'iPhone: tap Share, then Add to Home Screen.',
  'info.install.android': 'Android: open the browser menu, then Install app.',
  'info.install.button': 'Install',
  'info.install.done': 'Installed. It also opens without a connection.',
  'info.open.title': 'Preview another scan',
  'info.open.body': 'Open a .glb file from this device. It is shown here only and is not uploaded.',
  'info.open.button': 'Choose a file',
  'info.share': 'Share link',
  'info.shared': 'Link copied',
  'info.lang': 'Language',
  'info.close': 'Close',
  'capture.title': 'New scan',
  'capture.back': 'Back to the viewer',
  'capture.lead': 'Four photos, one walk around the person.',
  'capture.tip.wall': 'Plain wall behind, even light, no flash',
  'capture.tip.frame': 'Whole body in frame, head to shoes',
  'capture.tip.pose': 'Standing straight, arms slightly away from the body',
  'capture.tip.phone': 'Phone upright at chest height, same distance each time',
  'capture.view.front': 'Front',
  'capture.view.left': 'Left side',
  'capture.view.back': 'Back',
  'capture.view.right': 'Right side',
  'capture.required': 'Required',
  'capture.take': 'Take photo',
  'capture.retake': 'Retake',
  'capture.remove': 'Remove photo',
  'capture.count': '{n} of 4',
  'capture.create': 'Create avatar',
  'capture.needFront': 'Start with the front photo.',
  'capture.ready': 'Ready to create the avatar.',
  'capture.share': 'Share photo set',
  'capture.sample': 'Use a sample photo',
  'capture.readyPhone': 'Ready. The figure is built on this phone, from the front photo and the back photo if there is one.',
  'capture.phone.engine': 'Getting the 3D engine ready. The first time, it downloads about 45 MB.',
  'capture.phone.person': 'Finding the person in the photo',
  'capture.phone.depth': 'Reading the shape of the body',
  'capture.phone.figure': 'Building the figure',
  'capture.phone.noPerson': 'No person was found in that photo. Use one that shows the whole body.',
  'capture.phone.failed': 'This phone could not build the figure. Try again, or share the photo set.',
  'capture.shareFail': 'Sharing is not available in this browser.',
  'capture.preparing': 'Preparing photos',
  'capture.sending': 'Sending photos',
  'capture.working': 'Building the avatar',
  'capture.failed': 'The avatar could not be created. Try again.',
  'capture.badPhoto': 'That photo could not be read. Take it again.',
  'capture.code': 'Access code',
  'capture.codeAsk': 'Enter the access code for this scanner, then create the avatar.',
  'capture.minutes': 'This usually takes a few minutes. Keep this screen open.',
};

export type Key = keyof typeof en;

const es: Record<Key, string> = {
  'app.title': 'Avatar 3D',
  'meta.sample': 'Figura de muestra',
  'meta.local': 'Archivo local',
  'meta.new': 'Nuevo escaneo',
  'scene.label': 'Figura tridimensional. Arrastra para girarla, pellizca para acercar.',
  'bar.capture': 'Escanear',
  'bar.info': 'Información y opciones',
  'hint.touch': 'Arrastra para girar · Pellizca para acercar · Doble toque para ver el detalle',
  'hint.mouse': 'Arrastra para girar · Desplaza para acercar · Doble clic para ver el detalle',
  'dial.label': 'Ángulo de vista',
  'dial.caption': 'Ángulo',
  'view.label': 'Vista',
  'view.full': 'Cuerpo',
  'view.face': 'Rostro',
  'finish.label': 'Acabado',
  'finish.colour': 'Color',
  'finish.figurine': 'Figura',
  'spin.label': 'Girar automáticamente',
  'loader.loading': 'Cargando escaneo',
  'loader.preparing': 'Preparando',
  'fault.title': 'No se pudo abrir el escaneo',
  'fault.network': 'Revisa la conexión e inténtalo de nuevo.',
  'fault.missing': 'Este enlace no corresponde a ningún escaneo.',
  'fault.file': 'Ese archivo no es un escaneo que este visor pueda leer. Usa un archivo .glb.',
  'fault.webgl': 'Este navegador no puede mostrar gráficos 3D. Prueba con una versión actual de Safari o Chrome.',
  'fault.retry': 'Reintentar',
  'fault.sample': 'Abrir la muestra',
  'info.title': 'Sobre esta prueba',
  'info.lead':
    'Una figura escaneada, abierta en el teléfono, para girarla y examinarla como lo haría un visitante. Sin instalar una aplicación y sin iniciar sesión.',
  'info.sampleNote':
    'La figura que se muestra es un sustituto creado para esta prueba. El escaneo de una persona real la reemplaza sin cambiar nada en el visor.',
  'info.photoNote':
    'Esta figura se creó a partir de una sola foto de un modelo. Los lados y la espalda son una estimación, y el rostro es menos nítido que en un escaneo real.',
  'info.phoneNote':
    'Esta figura se creó en este dispositivo a partir de tu foto. El frente es la propia foto. La profundidad es una estimación, y la espalda se rellena si no se tomó una foto de espalda.',
  'info.spec.figure': 'Figura',
  'info.spec.triangles': 'Triángulos',
  'info.spec.size': 'Tamaño',
  'info.spec.format': 'Formato',
  'info.spec.formatValue': 'glTF binario (.glb)',
  'info.move.title': 'Cómo moverse',
  'info.move.turn': 'Girar',
  'info.move.turnHow': 'Arrastra, o desliza la escala de ángulo',
  'info.move.zoom': 'Acercar',
  'info.move.zoomHow': 'Pellizca, o toca dos veces un detalle',
  'info.move.pan': 'Desplazar',
  'info.move.panHow': 'Arrastra con dos dedos',
  'info.install.title': 'Guárdalo en la pantalla de inicio',
  'info.install.ios': 'iPhone: toca Compartir y luego Añadir a pantalla de inicio.',
  'info.install.android': 'Android: abre el menú del navegador y luego Instalar aplicación.',
  'info.install.button': 'Instalar',
  'info.install.done': 'Instalado. También se abre sin conexión.',
  'info.open.title': 'Ver otro escaneo',
  'info.open.body': 'Abre un archivo .glb de este dispositivo. Solo se muestra aquí y no se sube a ningún sitio.',
  'info.open.button': 'Elegir un archivo',
  'info.share': 'Compartir enlace',
  'info.shared': 'Enlace copiado',
  'info.lang': 'Idioma',
  'info.close': 'Cerrar',
  'capture.title': 'Nuevo escaneo',
  'capture.back': 'Volver al visor',
  'capture.lead': 'Cuatro fotos, una vuelta alrededor de la persona.',
  'capture.tip.wall': 'Pared lisa de fondo, luz pareja, sin flash',
  'capture.tip.frame': 'Cuerpo entero en el encuadre, de la cabeza a los zapatos',
  'capture.tip.pose': 'De pie y recto, brazos algo separados del cuerpo',
  'capture.tip.phone': 'Teléfono vertical a la altura del pecho, siempre a la misma distancia',
  'capture.view.front': 'Frente',
  'capture.view.left': 'Lado izquierdo',
  'capture.view.back': 'Espalda',
  'capture.view.right': 'Lado derecho',
  'capture.required': 'Obligatoria',
  'capture.take': 'Tomar foto',
  'capture.retake': 'Repetir',
  'capture.remove': 'Quitar foto',
  'capture.count': '{n} de 4',
  'capture.create': 'Crear avatar',
  'capture.needFront': 'Empieza por la foto de frente.',
  'capture.ready': 'Todo listo para crear el avatar.',
  'capture.share': 'Compartir fotos',
  'capture.sample': 'Usar una foto de muestra',
  'capture.readyPhone': 'Todo listo. La figura se crea en este teléfono, con la foto de frente y la de espalda si la hay.',
  'capture.phone.engine': 'Preparando el motor 3D. La primera vez descarga unos 45 MB.',
  'capture.phone.person': 'Buscando a la persona en la foto',
  'capture.phone.depth': 'Leyendo la forma del cuerpo',
  'capture.phone.figure': 'Construyendo la figura',
  'capture.phone.noPerson': 'No se encontró a nadie en esa foto. Usa una que muestre el cuerpo entero.',
  'capture.phone.failed': 'Este teléfono no pudo crear la figura. Inténtalo de nuevo o comparte las fotos.',
  'capture.shareFail': 'Este navegador no permite compartir.',
  'capture.preparing': 'Preparando las fotos',
  'capture.sending': 'Enviando las fotos',
  'capture.working': 'Construyendo el avatar',
  'capture.failed': 'No se pudo crear el avatar. Inténtalo de nuevo.',
  'capture.badPhoto': 'No se pudo leer esa foto. Tómala de nuevo.',
  'capture.code': 'Código de acceso',
  'capture.codeAsk': 'Escribe el código de acceso de este escáner y luego crea el avatar.',
  'capture.minutes': 'Suele tardar unos minutos. Mantén esta pantalla abierta.',
};

export const STRINGS: Record<Lang, Record<Key, string>> = { en, es };
export const LANGS: Lang[] = ['en', 'es'];

const STORE_KEY = 'avatar3d.lang';

/** Picks the language: the link first, then a saved choice, then the phone's own. */
export function pickLang(search: string, saved: string | null, preferred: readonly string[]): Lang {
  const fromLink = new URLSearchParams(search).get('lang');
  for (const candidate of [fromLink, saved, ...preferred]) {
    const short = candidate?.toLowerCase().slice(0, 2);
    if (short === 'en' || short === 'es') return short;
  }
  return 'en';
}

let current: Lang = 'en';

export function getLang(): Lang {
  return current;
}

export function t(key: Key, values: Record<string, string | number> = {}): string {
  let text = STRINGS[current][key] ?? STRINGS.en[key] ?? key;
  for (const [name, value] of Object.entries(values)) text = text.replace(`{${name}}`, String(value));
  return text;
}

/** Writes the current language into every element marked for translation. */
export function applyLang(lang: Lang, root: ParentNode = document): void {
  current = lang;
  document.documentElement.lang = lang;
  for (const node of root.querySelectorAll<HTMLElement>('[data-i18n]')) {
    node.textContent = t(node.dataset.i18n as Key);
  }
  for (const node of root.querySelectorAll<HTMLElement>('[data-i18n-label]')) {
    node.setAttribute('aria-label', t(node.dataset.i18nLabel as Key));
  }
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(STORE_KEY, lang);
  } catch {
    // Private browsing can refuse storage; the choice then lasts for this visit.
  }
}

export function savedLang(): string | null {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(current).format(value);
}

export function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  const digits = mb < 10 ? 1 : 0;
  return `${new Intl.NumberFormat(current, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(mb)} MB`;
}
