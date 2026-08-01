export const TRACKING_LANGUAGES = ["en", "es", "hi", "pa", "fr"] as const;

export type TrackingLanguage = (typeof TRACKING_LANGUAGES)[number];

export type TrackingErrorKey =
  | "offlineSaveError"
  | "deliveryError"
  | "queueSyncError"
  | "linkOpenError"
  | "actionSyncError"
  | "singleNeedsConnection"
  | "invalidTimestampError";

export type TrackingCopy = {
  consent: string;
  intro: string;
  disclosure: string;
  liveLocationRequest: string;
  sandboxLocationTest: string;
  testSession: string;
  secureLinkVerified: string;
  verifiedBusiness: string;
  verifiedLegalName: string;
  assignedTo: string;
  vehicleUnit: string;
  jobWorkOrder: string;
  reasonForLocation: string;
  requestedDuration: string;
  requestedBy: string;
  supportPhone: string;
  expires: string;
  loadingTitle: string;
  loadingBody: string;
  readyTitle: string;
  readyBody: string;
  permissionTitle: string;
  permissionContinuousBody: string;
  permissionOnceBody: string;
  permissionInstruction: string;
  locatingTitle: string;
  locatingBody: string;
  sharingTitle: string;
  sharingBody: string;
  queuedTitle: string;
  queuedBody: string;
  sharedOnceTitle: string;
  sharedOnceBody: string;
  pausedTitle: string;
  pausedBody: string;
  deniedTitle: string;
  deniedBody: string;
  unavailableTitle: string;
  unavailableBody: string;
  expiredTitle: string;
  expiredBody: string;
  replacedTitle: string;
  replacedBody: string;
  closedTitle: string;
  closedBody: string;
  errorTitle: string;
  errorBody: string;
  start: string;
  shareOnce: string;
  shareOnceAgain: string;
  allowContinuous: string;
  allowOnce: string;
  cancel: string;
  retry: string;
  stop: string;
  restart: string;
  map: string;
  accuracy: string;
  lastUpdate: string;
  speed: string;
  foreground: string;
  foregroundBody: string;
  secure: string;
  online: string;
  offline: string;
  language: string;
  homeAria: string;
  loadingKicker: string;
  readyKicker: string;
  permissionKicker: string;
  locatingKicker: string;
  queuedKicker: string;
  sharedOnceKicker: string;
  pausedKicker: string;
  deniedKicker: string;
  unavailableKicker: string;
  expiredKicker: string;
  replacedKicker: string;
  closedKicker: string;
  errorKicker: string;
  offlineSaveError: string;
  deliveryError: string;
  queueSyncError: string;
  linkOpenError: string;
  actionSyncError: string;
  singleNeedsConnection: string;
  invalidTimestampError: string;
  durationHours: (count: number) => string;
  durationMinutes: (count: number) => string;
  updatesDelivered: (count: number) => string;
};

export const TRACKING_LANGUAGE_OPTIONS: ReadonlyArray<{
  value: TrackingLanguage;
  label: string;
}> = [
  { value: "en", label: "English" },
  { value: "es", label: "Español" },
  { value: "hi", label: "हिन्दी" },
  { value: "pa", label: "ਪੰਜਾਬੀ" },
  { value: "fr", label: "Français" },
];

export const trackingCopy = {
  en: {
    consent: "You decide when sharing starts and stops.",
    intro: "Share your live location with",
    disclosure:
      "Locate Now sends GPS coordinates only after your consent, while this page is open and sharing is active.",
    liveLocationRequest: "LIVE LOCATION REQUEST",
    sandboxLocationTest: "SANDBOX LOCATION TEST",
    testSession: "Test session",
    secureLinkVerified: "Secure link verified",
    verifiedBusiness: "Verified business",
    verifiedLegalName: "VERIFIED LEGAL BUSINESS",
    assignedTo: "ASSIGNED TO",
    vehicleUnit: "TRUCK / TRAILER / UNIT",
    jobWorkOrder: "JOB / WORK ORDER",
    reasonForLocation: "WHY LOCATION IS REQUESTED",
    requestedDuration: "REQUESTED SHARING WINDOW",
    requestedBy: "REQUESTED BY",
    supportPhone: "SUPPORT PHONE",
    expires: "LINK EXPIRES",
    loadingTitle: "Opening secure request…",
    loadingBody: "Verifying this location-sharing link.",
    readyTitle: "Ready when you are.",
    readyBody:
      "Choose continuous sharing or send your current location one time. Nothing is shared until you confirm.",
    permissionTitle: "Review the location permission.",
    permissionContinuousBody:
      "After you continue, your browser will ask for location access. Choose Allow and enable Precise Location to share updates while this page stays open.",
    permissionOnceBody:
      "After you continue, your browser will ask for location access. Choose Allow to send one current position; this device will stop immediately afterward.",
    permissionInstruction:
      "The browser permission prompt appears only after you press the button below.",
    locatingTitle: "Finding your precise position…",
    locatingBody: "This can take a few seconds, especially indoors.",
    sharingTitle: "Live location is sharing.",
    sharingBody: "Consented updates are being delivered securely.",
    queuedTitle: "Updates are queued.",
    queuedBody:
      "Keep this page open. We will deliver them when your connection returns.",
    sharedOnceTitle: "Current location shared once.",
    sharedOnceBody:
      "This device is no longer sharing. The service request remains open until the sender closes it.",
    pausedTitle: "Sharing stopped on this device.",
    pausedBody:
      "This device is not sending location. The service request remains open until the sender closes it.",
    deniedTitle: "Location access is blocked.",
    deniedBody:
      "Open this browser’s site settings, set Location to Allow, enable Precise Location, then try again.",
    unavailableTitle: "Location is unavailable.",
    unavailableBody:
      "Check that device location services are on, move near a window or outdoors, then try again.",
    expiredTitle: "This location link has expired.",
    expiredBody: "Ask the sender to create a new secure location link.",
    replacedTitle: "This location link was replaced.",
    replacedBody: "Ask the sender for the newest secure location link.",
    closedTitle: "This location request has ended.",
    closedBody: "No more location updates can be sent with this link.",
    errorTitle: "We could not continue.",
    errorBody: "Check your connection and try again.",
    start: "Start live sharing",
    shareOnce: "Share current location once",
    shareOnceAgain: "Share current location again",
    allowContinuous: "Continue to browser permission",
    allowOnce: "Allow and share once",
    cancel: "Not now",
    retry: "Try again",
    stop: "Stop sharing from this device",
    restart: "Restart live sharing",
    map: "Open in Maps",
    accuracy: "Accuracy",
    lastUpdate: "Last update",
    speed: "Speed",
    foreground: "Keep this page open",
    foregroundBody:
      "Mobile browsers may pause GPS after the screen locks or this page moves to the background.",
    secure: "Encrypted in transit",
    online: "Online",
    offline: "Offline",
    language: "Language",
    homeAria: "Locate Now home",
    loadingKicker: "SECURE LINK",
    readyKicker: "YOUR CONSENT",
    permissionKicker: "BEFORE THE PROMPT",
    locatingKicker: "REQUESTING LOCATION",
    queuedKicker: "WAITING FOR CONNECTION",
    sharedOnceKicker: "DELIVERED",
    pausedKicker: "STOPPED",
    deniedKicker: "PERMISSION NEEDED",
    unavailableKicker: "LOCATION UNAVAILABLE",
    expiredKicker: "EXPIRED",
    replacedKicker: "LINK REPLACED",
    closedKicker: "REQUEST CLOSED",
    errorKicker: "ACTION NEEDED",
    offlineSaveError:
      "This browser could not save an offline update. Keep this page open and reconnect.",
    deliveryError: "Your location update could not be delivered. Please try again.",
    queueSyncError: "Queued updates could not be synchronized. Please reconnect and try again.",
    linkOpenError: "This secure location link could not be opened.",
    actionSyncError: "The sharing status could not be synchronized. Please try again.",
    singleNeedsConnection:
      "A one-time location needs an internet connection. Reconnect and try again.",
    invalidTimestampError:
      "Your device time prevented this location from being accepted. Check the clock and try again.",
    durationHours: (count) =>
      `${count} ${count === 1 ? "hour" : "hours"}`,
    durationMinutes: (count) =>
      `${count} ${count === 1 ? "minute" : "minutes"}`,
    updatesDelivered: (count) =>
      `${count} ${count === 1 ? "UPDATE" : "UPDATES"} DELIVERED`,
  },
  es: {
    consent: "Tú decides cuándo empieza y termina el uso compartido.",
    intro: "Comparte tu ubicación en vivo con",
    disclosure:
      "Locate Now envía coordenadas GPS solo con tu consentimiento, mientras esta página está abierta y el uso compartido está activo.",
    liveLocationRequest: "SOLICITUD DE UBICACIÓN EN VIVO",
    sandboxLocationTest: "PRUEBA DE UBICACIÓN DE DEMOSTRACIÓN",
    testSession: "Sesión de prueba",
    secureLinkVerified: "Enlace seguro verificado",
    verifiedBusiness: "Empresa verificada",
    verifiedLegalName: "NOMBRE LEGAL VERIFICADO",
    assignedTo: "ASIGNADO A",
    vehicleUnit: "CAMIÓN / REMOLQUE / UNIDAD",
    jobWorkOrder: "TRABAJO / ORDEN DE TRABAJO",
    reasonForLocation: "MOTIVO DE LA SOLICITUD",
    requestedDuration: "PERÍODO DE USO COMPARTIDO",
    requestedBy: "SOLICITADO POR",
    supportPhone: "TELÉFONO DE ASISTENCIA",
    expires: "EL ENLACE VENCE",
    loadingTitle: "Abriendo la solicitud segura…",
    loadingBody: "Verificando este enlace para compartir ubicación.",
    readyTitle: "Listo cuando tú lo estés.",
    readyBody:
      "Elige compartir continuamente o enviar tu ubicación actual una vez. Nada se comparte hasta que confirmes.",
    permissionTitle: "Revisa el permiso de ubicación.",
    permissionContinuousBody:
      "Después de continuar, el navegador pedirá acceso a tu ubicación. Elige Permitir y activa la ubicación precisa para compartir mientras esta página esté abierta.",
    permissionOnceBody:
      "Después de continuar, el navegador pedirá acceso a tu ubicación. Elige Permitir para enviar una posición actual; este dispositivo se detendrá inmediatamente después.",
    permissionInstruction:
      "El aviso de permiso del navegador aparece solo después de pulsar el botón siguiente.",
    locatingTitle: "Buscando tu posición precisa…",
    locatingBody: "Puede tardar unos segundos, especialmente en interiores.",
    sharingTitle: "Tu ubicación en vivo se está compartiendo.",
    sharingBody: "Las actualizaciones autorizadas se envían de forma segura.",
    queuedTitle: "Las actualizaciones están en espera.",
    queuedBody:
      "Mantén esta página abierta. Las enviaremos cuando vuelva la conexión.",
    sharedOnceTitle: "Ubicación actual compartida una vez.",
    sharedOnceBody:
      "Este dispositivo ya no comparte. La solicitud de servicio sigue abierta hasta que el remitente la cierre.",
    pausedTitle: "Se dejó de compartir desde este dispositivo.",
    pausedBody:
      "Este dispositivo no está enviando ubicación. La solicitud de servicio sigue abierta hasta que el remitente la cierre.",
    deniedTitle: "El acceso a la ubicación está bloqueado.",
    deniedBody:
      "Abre la configuración del sitio en el navegador, establece Ubicación en Permitir, activa la ubicación precisa e inténtalo de nuevo.",
    unavailableTitle: "La ubicación no está disponible.",
    unavailableBody:
      "Comprueba que la ubicación del dispositivo esté activada, acércate a una ventana o sal al exterior e inténtalo de nuevo.",
    expiredTitle: "Este enlace de ubicación venció.",
    expiredBody: "Pide al remitente que cree un nuevo enlace seguro de ubicación.",
    replacedTitle: "Este enlace de ubicación fue reemplazado.",
    replacedBody: "Pide al remitente el enlace seguro de ubicación más reciente.",
    closedTitle: "Esta solicitud de ubicación terminó.",
    closedBody: "Este enlace ya no puede enviar actualizaciones de ubicación.",
    errorTitle: "No pudimos continuar.",
    errorBody: "Comprueba tu conexión e inténtalo de nuevo.",
    start: "Comenzar a compartir en vivo",
    shareOnce: "Compartir ubicación actual una vez",
    shareOnceAgain: "Compartir ubicación actual de nuevo",
    allowContinuous: "Continuar al permiso del navegador",
    allowOnce: "Permitir y compartir una vez",
    cancel: "Ahora no",
    retry: "Intentar de nuevo",
    stop: "Dejar de compartir desde este dispositivo",
    restart: "Reiniciar ubicación en vivo",
    map: "Abrir en Mapas",
    accuracy: "Precisión",
    lastUpdate: "Última actualización",
    speed: "Velocidad",
    foreground: "Mantén esta página abierta",
    foregroundBody:
      "El navegador puede pausar el GPS al bloquear la pantalla o dejar esta página en segundo plano.",
    secure: "Cifrado en tránsito",
    online: "En línea",
    offline: "Sin conexión",
    language: "Idioma",
    homeAria: "Inicio de Locate Now",
    loadingKicker: "ENLACE SEGURO",
    readyKicker: "TU CONSENTIMIENTO",
    permissionKicker: "ANTES DEL AVISO",
    locatingKicker: "SOLICITANDO UBICACIÓN",
    queuedKicker: "ESPERANDO CONEXIÓN",
    sharedOnceKicker: "ENTREGADA",
    pausedKicker: "DETENIDO",
    deniedKicker: "SE NECESITA PERMISO",
    unavailableKicker: "UBICACIÓN NO DISPONIBLE",
    expiredKicker: "VENCIDO",
    replacedKicker: "ENLACE REEMPLAZADO",
    closedKicker: "SOLICITUD CERRADA",
    errorKicker: "SE REQUIERE UNA ACCIÓN",
    offlineSaveError:
      "Este navegador no pudo guardar una actualización sin conexión. Mantén esta página abierta y vuelve a conectarte.",
    deliveryError: "No se pudo enviar tu ubicación. Inténtalo de nuevo.",
    queueSyncError:
      "No se pudieron sincronizar las actualizaciones pendientes. Vuelve a conectarte e inténtalo de nuevo.",
    linkOpenError: "No se pudo abrir este enlace seguro de ubicación.",
    actionSyncError:
      "No se pudo sincronizar el estado de uso compartido. Inténtalo de nuevo.",
    singleNeedsConnection:
      "Una ubicación única necesita conexión a internet. Vuelve a conectarte e inténtalo de nuevo.",
    invalidTimestampError:
      "La hora del dispositivo impidió aceptar la ubicación. Comprueba el reloj e inténtalo de nuevo.",
    durationHours: (count) =>
      `${count} ${count === 1 ? "hora" : "horas"}`,
    durationMinutes: (count) =>
      `${count} ${count === 1 ? "minuto" : "minutos"}`,
    updatesDelivered: (count) =>
      `${count} ${count === 1 ? "ACTUALIZACIÓN ENTREGADA" : "ACTUALIZACIONES ENTREGADAS"}`,
  },
  hi: {
    consent: "लोकेशन साझा करना कब शुरू और बंद हो, यह आप तय करते हैं।",
    intro: "अपनी लाइव लोकेशन इनके साथ साझा करें:",
    disclosure:
      "Locate Now आपकी सहमति के बाद ही GPS निर्देशांक भेजता है, और केवल तब जब यह पेज खुला हो तथा शेयरिंग चालू हो।",
    liveLocationRequest: "लाइव लोकेशन अनुरोध",
    sandboxLocationTest: "डेमो लोकेशन टेस्ट",
    testSession: "टेस्ट सत्र",
    secureLinkVerified: "सुरक्षित लिंक सत्यापित",
    verifiedBusiness: "सत्यापित व्यवसाय",
    verifiedLegalName: "सत्यापित कानूनी व्यावसायिक नाम",
    assignedTo: "जिन्हें सौंपा गया",
    vehicleUnit: "ट्रक / ट्रेलर / यूनिट",
    jobWorkOrder: "जॉब / वर्क ऑर्डर",
    reasonForLocation: "लोकेशन माँगने का कारण",
    requestedDuration: "अनुरोधित शेयरिंग अवधि",
    requestedBy: "अनुरोधकर्ता",
    supportPhone: "सहायता फ़ोन",
    expires: "लिंक की समय-सीमा",
    loadingTitle: "सुरक्षित अनुरोध खोला जा रहा है…",
    loadingBody: "इस लोकेशन-शेयरिंग लिंक की पुष्टि की जा रही है।",
    readyTitle: "आप जब तैयार हों।",
    readyBody:
      "लगातार शेयरिंग चुनें या अपनी मौजूदा लोकेशन केवल एक बार भेजें। पुष्टि से पहले कुछ भी साझा नहीं होगा।",
    permissionTitle: "लोकेशन अनुमति की जानकारी देखें।",
    permissionContinuousBody:
      "जारी रखने के बाद ब्राउज़र लोकेशन की अनुमति मांगेगा। अनुमति दें और सटीक लोकेशन चालू रखें, ताकि यह पेज खुला रहने तक अपडेट साझा हों।",
    permissionOnceBody:
      "जारी रखने के बाद ब्राउज़र लोकेशन की अनुमति मांगेगा। एक मौजूदा लोकेशन भेजने के लिए अनुमति दें; उसके तुरंत बाद यह डिवाइस शेयरिंग बंद कर देगा।",
    permissionInstruction:
      "ब्राउज़र का अनुमति संदेश नीचे वाला बटन दबाने के बाद ही दिखाई देगा।",
    locatingTitle: "आपकी सटीक लोकेशन खोजी जा रही है…",
    locatingBody: "खासकर घर के अंदर, इसमें कुछ सेकंड लग सकते हैं।",
    sharingTitle: "लाइव लोकेशन साझा हो रही है।",
    sharingBody: "आपकी सहमति वाले अपडेट सुरक्षित रूप से भेजे जा रहे हैं।",
    queuedTitle: "अपडेट कतार में हैं।",
    queuedBody: "यह पेज खुला रखें। कनेक्शन लौटते ही हम उन्हें भेज देंगे।",
    sharedOnceTitle: "मौजूदा लोकेशन एक बार साझा कर दी गई।",
    sharedOnceBody:
      "यह डिवाइस अब लोकेशन साझा नहीं कर रहा। सेवा अनुरोध प्रेषक द्वारा बंद किए जाने तक खुला रहेगा।",
    pausedTitle: "इस डिवाइस से शेयरिंग बंद है।",
    pausedBody:
      "यह डिवाइस लोकेशन नहीं भेज रहा। सेवा अनुरोध प्रेषक द्वारा बंद किए जाने तक खुला रहेगा।",
    deniedTitle: "लोकेशन की अनुमति अवरुद्ध है।",
    deniedBody:
      "ब्राउज़र की साइट सेटिंग खोलें, लोकेशन को अनुमति दें, सटीक लोकेशन चालू करें और फिर कोशिश करें।",
    unavailableTitle: "लोकेशन उपलब्ध नहीं है।",
    unavailableBody:
      "डिवाइस की लोकेशन सेवा चालू होने की जांच करें, खिड़की के पास या बाहर जाएं और फिर कोशिश करें।",
    expiredTitle: "इस लोकेशन लिंक की समय-सीमा समाप्त हो गई।",
    expiredBody: "प्रेषक से नया सुरक्षित लोकेशन लिंक बनाने को कहें।",
    replacedTitle: "यह लोकेशन लिंक बदल दिया गया है।",
    replacedBody: "प्रेषक से सबसे नया सुरक्षित लोकेशन लिंक मांगें।",
    closedTitle: "यह लोकेशन अनुरोध समाप्त हो गया है।",
    closedBody: "इस लिंक से अब और लोकेशन अपडेट नहीं भेजे जा सकते।",
    errorTitle: "हम आगे नहीं बढ़ सके।",
    errorBody: "अपना कनेक्शन जांचें और फिर कोशिश करें।",
    start: "लाइव शेयरिंग शुरू करें",
    shareOnce: "मौजूदा लोकेशन एक बार साझा करें",
    shareOnceAgain: "मौजूदा लोकेशन फिर साझा करें",
    allowContinuous: "ब्राउज़र की अनुमति पर जाएं",
    allowOnce: "अनुमति देकर एक बार साझा करें",
    cancel: "अभी नहीं",
    retry: "फिर कोशिश करें",
    stop: "इस डिवाइस से शेयरिंग बंद करें",
    restart: "लाइव शेयरिंग फिर शुरू करें",
    map: "मैप में खोलें",
    accuracy: "सटीकता",
    lastUpdate: "अंतिम अपडेट",
    speed: "गति",
    foreground: "यह पेज खुला रखें",
    foregroundBody:
      "स्क्रीन लॉक होने या यह पेज पृष्ठभूमि में जाने पर मोबाइल ब्राउज़र GPS रोक सकता है।",
    secure: "भेजते समय एन्क्रिप्टेड",
    online: "ऑनलाइन",
    offline: "ऑफलाइन",
    language: "भाषा",
    homeAria: "Locate Now होम",
    loadingKicker: "सुरक्षित लिंक",
    readyKicker: "आपकी सहमति",
    permissionKicker: "अनुमति संदेश से पहले",
    locatingKicker: "लोकेशन मांगी जा रही है",
    queuedKicker: "कनेक्शन की प्रतीक्षा",
    sharedOnceKicker: "भेज दी गई",
    pausedKicker: "बंद",
    deniedKicker: "अनुमति आवश्यक",
    unavailableKicker: "लोकेशन उपलब्ध नहीं",
    expiredKicker: "समय-सीमा समाप्त",
    replacedKicker: "लिंक बदला गया",
    closedKicker: "अनुरोध बंद",
    errorKicker: "कार्रवाई आवश्यक",
    offlineSaveError:
      "यह ब्राउज़र ऑफलाइन अपडेट सहेज नहीं सका। यह पेज खुला रखें और दोबारा कनेक्ट करें।",
    deliveryError: "आपकी लोकेशन भेजी नहीं जा सकी। फिर कोशिश करें।",
    queueSyncError:
      "कतार में रखे अपडेट सिंक नहीं हो सके। दोबारा कनेक्ट करके फिर कोशिश करें।",
    linkOpenError: "यह सुरक्षित लोकेशन लिंक खोला नहीं जा सका।",
    actionSyncError: "शेयरिंग की स्थिति सिंक नहीं हो सकी। फिर कोशिश करें।",
    singleNeedsConnection:
      "एक बार लोकेशन भेजने के लिए इंटरनेट चाहिए। दोबारा कनेक्ट करके फिर कोशिश करें।",
    invalidTimestampError:
      "डिवाइस के समय के कारण लोकेशन स्वीकार नहीं हुई। घड़ी जांचें और फिर कोशिश करें।",
    durationHours: (count) => `${count} घंटे`,
    durationMinutes: (count) => `${count} मिनट`,
    updatesDelivered: (count) => `${count} अपडेट भेजे गए`,
  },
  pa: {
    consent: "ਲੋਕੇਸ਼ਨ ਸਾਂਝੀ ਕਰਨੀ ਕਦੋਂ ਸ਼ੁਰੂ ਤੇ ਬੰਦ ਹੋਵੇ, ਇਹ ਤੁਸੀਂ ਤੈਅ ਕਰਦੇ ਹੋ।",
    intro: "ਆਪਣੀ ਲਾਈਵ ਲੋਕੇਸ਼ਨ ਇਨ੍ਹਾਂ ਨਾਲ ਸਾਂਝੀ ਕਰੋ:",
    disclosure:
      "Locate Now ਤੁਹਾਡੀ ਸਹਿਮਤੀ ਤੋਂ ਬਾਅਦ ਹੀ GPS ਕੋਆਰਡੀਨੇਟ ਭੇਜਦਾ ਹੈ, ਅਤੇ ਕੇਵਲ ਜਦੋਂ ਇਹ ਪੰਨਾ ਖੁੱਲ੍ਹਾ ਹੋਵੇ ਤੇ ਸ਼ੇਅਰਿੰਗ ਚਾਲੂ ਹੋਵੇ।",
    liveLocationRequest: "ਲਾਈਵ ਲੋਕੇਸ਼ਨ ਬੇਨਤੀ",
    sandboxLocationTest: "ਡੈਮੋ ਲੋਕੇਸ਼ਨ ਟੈਸਟ",
    testSession: "ਟੈਸਟ ਸੈਸ਼ਨ",
    secureLinkVerified: "ਸੁਰੱਖਿਅਤ ਲਿੰਕ ਦੀ ਪੁਸ਼ਟੀ ਹੋਈ",
    verifiedBusiness: "ਤਸਦੀਕਸ਼ੁਦਾ ਕਾਰੋਬਾਰ",
    verifiedLegalName: "ਤਸਦੀਕਸ਼ੁਦਾ ਕਾਨੂੰਨੀ ਕਾਰੋਬਾਰੀ ਨਾਮ",
    assignedTo: "ਜਿਸਨੂੰ ਸੌਂਪਿਆ",
    vehicleUnit: "ਟਰੱਕ / ਟ੍ਰੇਲਰ / ਯੂਨਿਟ",
    jobWorkOrder: "ਜੌਬ / ਵਰਕ ਆਰਡਰ",
    reasonForLocation: "ਲੋਕੇਸ਼ਨ ਮੰਗਣ ਦਾ ਕਾਰਨ",
    requestedDuration: "ਮੰਗੀ ਗਈ ਸ਼ੇਅਰਿੰਗ ਮਿਆਦ",
    requestedBy: "ਬੇਨਤੀ ਕਰਨ ਵਾਲਾ",
    supportPhone: "ਸਹਾਇਤਾ ਫ਼ੋਨ",
    expires: "ਲਿੰਕ ਦੀ ਮਿਆਦ",
    loadingTitle: "ਸੁਰੱਖਿਅਤ ਬੇਨਤੀ ਖੋਲ੍ਹੀ ਜਾ ਰਹੀ ਹੈ…",
    loadingBody: "ਇਸ ਲੋਕੇਸ਼ਨ-ਸ਼ੇਅਰਿੰਗ ਲਿੰਕ ਦੀ ਪੁਸ਼ਟੀ ਕੀਤੀ ਜਾ ਰਹੀ ਹੈ।",
    readyTitle: "ਜਦੋਂ ਤੁਸੀਂ ਤਿਆਰ ਹੋ।",
    readyBody:
      "ਲਗਾਤਾਰ ਸ਼ੇਅਰਿੰਗ ਚੁਣੋ ਜਾਂ ਆਪਣੀ ਮੌਜੂਦਾ ਲੋਕੇਸ਼ਨ ਕੇਵਲ ਇੱਕ ਵਾਰ ਭੇਜੋ। ਪੁਸ਼ਟੀ ਤੋਂ ਪਹਿਲਾਂ ਕੁਝ ਵੀ ਸਾਂਝਾ ਨਹੀਂ ਹੋਵੇਗਾ।",
    permissionTitle: "ਲੋਕੇਸ਼ਨ ਇਜਾਜ਼ਤ ਦੀ ਜਾਣਕਾਰੀ ਵੇਖੋ।",
    permissionContinuousBody:
      "ਜਾਰੀ ਰੱਖਣ ਤੋਂ ਬਾਅਦ ਬ੍ਰਾਊਜ਼ਰ ਲੋਕੇਸ਼ਨ ਦੀ ਇਜਾਜ਼ਤ ਮੰਗੇਗਾ। ਇਜਾਜ਼ਤ ਦਿਓ ਅਤੇ ਸਹੀ ਲੋਕੇਸ਼ਨ ਚਾਲੂ ਰੱਖੋ, ਤਾਂ ਜੋ ਇਹ ਪੰਨਾ ਖੁੱਲ੍ਹਾ ਰਹਿਣ ਤੱਕ ਅੱਪਡੇਟ ਸਾਂਝੇ ਹੋਣ।",
    permissionOnceBody:
      "ਜਾਰੀ ਰੱਖਣ ਤੋਂ ਬਾਅਦ ਬ੍ਰਾਊਜ਼ਰ ਲੋਕੇਸ਼ਨ ਦੀ ਇਜਾਜ਼ਤ ਮੰਗੇਗਾ। ਇੱਕ ਮੌਜੂਦਾ ਲੋਕੇਸ਼ਨ ਭੇਜਣ ਲਈ ਇਜਾਜ਼ਤ ਦਿਓ; ਇਸ ਤੋਂ ਤੁਰੰਤ ਬਾਅਦ ਇਹ ਡਿਵਾਈਸ ਸ਼ੇਅਰਿੰਗ ਬੰਦ ਕਰ ਦੇਵੇਗਾ।",
    permissionInstruction:
      "ਬ੍ਰਾਊਜ਼ਰ ਦਾ ਇਜਾਜ਼ਤ ਸੁਨੇਹਾ ਹੇਠਾਂ ਦਿੱਤਾ ਬਟਨ ਦਬਾਉਣ ਤੋਂ ਬਾਅਦ ਹੀ ਆਵੇਗਾ।",
    locatingTitle: "ਤੁਹਾਡੀ ਸਹੀ ਲੋਕੇਸ਼ਨ ਲੱਭੀ ਜਾ ਰਹੀ ਹੈ…",
    locatingBody: "ਖ਼ਾਸ ਕਰਕੇ ਅੰਦਰ, ਇਸ ਵਿੱਚ ਕੁਝ ਸਕਿੰਟ ਲੱਗ ਸਕਦੇ ਹਨ।",
    sharingTitle: "ਲਾਈਵ ਲੋਕੇਸ਼ਨ ਸਾਂਝੀ ਹੋ ਰਹੀ ਹੈ।",
    sharingBody: "ਤੁਹਾਡੀ ਸਹਿਮਤੀ ਵਾਲੇ ਅੱਪਡੇਟ ਸੁਰੱਖਿਅਤ ਢੰਗ ਨਾਲ ਭੇਜੇ ਜਾ ਰਹੇ ਹਨ।",
    queuedTitle: "ਅੱਪਡੇਟ ਕਤਾਰ ਵਿੱਚ ਹਨ।",
    queuedBody: "ਇਹ ਪੰਨਾ ਖੁੱਲ੍ਹਾ ਰੱਖੋ। ਕਨੈਕਸ਼ਨ ਵਾਪਸ ਆਉਂਦੇ ਹੀ ਅਸੀਂ ਉਹ ਭੇਜਾਂਗੇ।",
    sharedOnceTitle: "ਮੌਜੂਦਾ ਲੋਕੇਸ਼ਨ ਇੱਕ ਵਾਰ ਸਾਂਝੀ ਹੋ ਗਈ।",
    sharedOnceBody:
      "ਇਹ ਡਿਵਾਈਸ ਹੁਣ ਲੋਕੇਸ਼ਨ ਸਾਂਝੀ ਨਹੀਂ ਕਰ ਰਿਹਾ। ਸੇਵਾ ਬੇਨਤੀ ਭੇਜਣ ਵਾਲੇ ਵੱਲੋਂ ਬੰਦ ਕੀਤੇ ਜਾਣ ਤੱਕ ਖੁੱਲ੍ਹੀ ਰਹੇਗੀ।",
    pausedTitle: "ਇਸ ਡਿਵਾਈਸ ਤੋਂ ਸ਼ੇਅਰਿੰਗ ਬੰਦ ਹੈ।",
    pausedBody:
      "ਇਹ ਡਿਵਾਈਸ ਲੋਕੇਸ਼ਨ ਨਹੀਂ ਭੇਜ ਰਿਹਾ। ਸੇਵਾ ਬੇਨਤੀ ਭੇਜਣ ਵਾਲੇ ਵੱਲੋਂ ਬੰਦ ਕੀਤੇ ਜਾਣ ਤੱਕ ਖੁੱਲ੍ਹੀ ਰਹੇਗੀ।",
    deniedTitle: "ਲੋਕੇਸ਼ਨ ਦੀ ਇਜਾਜ਼ਤ ਬੰਦ ਹੈ।",
    deniedBody:
      "ਬ੍ਰਾਊਜ਼ਰ ਦੀ ਸਾਈਟ ਸੈਟਿੰਗ ਖੋਲ੍ਹੋ, ਲੋਕੇਸ਼ਨ ਨੂੰ ਇਜਾਜ਼ਤ ਦਿਓ, ਸਹੀ ਲੋਕੇਸ਼ਨ ਚਾਲੂ ਕਰੋ ਅਤੇ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    unavailableTitle: "ਲੋਕੇਸ਼ਨ ਉਪਲਬਧ ਨਹੀਂ ਹੈ।",
    unavailableBody:
      "ਜਾਂਚੋ ਕਿ ਡਿਵਾਈਸ ਦੀ ਲੋਕੇਸ਼ਨ ਸੇਵਾ ਚਾਲੂ ਹੈ, ਖਿੜਕੀ ਕੋਲ ਜਾਂ ਬਾਹਰ ਜਾਓ ਅਤੇ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    expiredTitle: "ਇਸ ਲੋਕੇਸ਼ਨ ਲਿੰਕ ਦੀ ਮਿਆਦ ਮੁੱਕ ਗਈ ਹੈ।",
    expiredBody: "ਭੇਜਣ ਵਾਲੇ ਨੂੰ ਨਵਾਂ ਸੁਰੱਖਿਅਤ ਲੋਕੇਸ਼ਨ ਲਿੰਕ ਬਣਾਉਣ ਲਈ ਕਹੋ।",
    replacedTitle: "ਇਹ ਲੋਕੇਸ਼ਨ ਲਿੰਕ ਬਦਲ ਦਿੱਤਾ ਗਿਆ ਹੈ।",
    replacedBody: "ਭੇਜਣ ਵਾਲੇ ਤੋਂ ਸਭ ਤੋਂ ਨਵਾਂ ਸੁਰੱਖਿਅਤ ਲੋਕੇਸ਼ਨ ਲਿੰਕ ਮੰਗੋ।",
    closedTitle: "ਇਹ ਲੋਕੇਸ਼ਨ ਬੇਨਤੀ ਖਤਮ ਹੋ ਗਈ ਹੈ।",
    closedBody: "ਇਸ ਲਿੰਕ ਨਾਲ ਹੁਣ ਹੋਰ ਲੋਕੇਸ਼ਨ ਅੱਪਡੇਟ ਨਹੀਂ ਭੇਜੇ ਜਾ ਸਕਦੇ।",
    errorTitle: "ਅਸੀਂ ਅੱਗੇ ਨਹੀਂ ਵੱਧ ਸਕੇ।",
    errorBody: "ਆਪਣਾ ਕਨੈਕਸ਼ਨ ਜਾਂਚੋ ਅਤੇ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    start: "ਲਾਈਵ ਸ਼ੇਅਰਿੰਗ ਸ਼ੁਰੂ ਕਰੋ",
    shareOnce: "ਮੌਜੂਦਾ ਲੋਕੇਸ਼ਨ ਇੱਕ ਵਾਰ ਸਾਂਝੀ ਕਰੋ",
    shareOnceAgain: "ਮੌਜੂਦਾ ਲੋਕੇਸ਼ਨ ਦੁਬਾਰਾ ਸਾਂਝੀ ਕਰੋ",
    allowContinuous: "ਬ੍ਰਾਊਜ਼ਰ ਦੀ ਇਜਾਜ਼ਤ ਵੱਲ ਜਾਓ",
    allowOnce: "ਇਜਾਜ਼ਤ ਦੇ ਕੇ ਇੱਕ ਵਾਰ ਸਾਂਝੀ ਕਰੋ",
    cancel: "ਹੁਣ ਨਹੀਂ",
    retry: "ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ",
    stop: "ਇਸ ਡਿਵਾਈਸ ਤੋਂ ਸ਼ੇਅਰਿੰਗ ਬੰਦ ਕਰੋ",
    restart: "ਲਾਈਵ ਸ਼ੇਅਰਿੰਗ ਦੁਬਾਰਾ ਸ਼ੁਰੂ ਕਰੋ",
    map: "ਮੈਪ ਵਿੱਚ ਖੋਲ੍ਹੋ",
    accuracy: "ਸਹੀਪਨ",
    lastUpdate: "ਆਖਰੀ ਅੱਪਡੇਟ",
    speed: "ਰਫ਼ਤਾਰ",
    foreground: "ਇਹ ਪੰਨਾ ਖੁੱਲ੍ਹਾ ਰੱਖੋ",
    foregroundBody:
      "ਸਕ੍ਰੀਨ ਲੌਕ ਹੋਣ ਜਾਂ ਇਹ ਪੰਨਾ ਪਿੱਛੇ ਜਾਣ ’ਤੇ ਮੋਬਾਈਲ ਬ੍ਰਾਊਜ਼ਰ GPS ਰੋਕ ਸਕਦਾ ਹੈ।",
    secure: "ਭੇਜਣ ਵੇਲੇ ਇਨਕ੍ਰਿਪਟਡ",
    online: "ਆਨਲਾਈਨ",
    offline: "ਆਫਲਾਈਨ",
    language: "ਭਾਸ਼ਾ",
    homeAria: "Locate Now ਮੁੱਖ ਪੰਨਾ",
    loadingKicker: "ਸੁਰੱਖਿਅਤ ਲਿੰਕ",
    readyKicker: "ਤੁਹਾਡੀ ਸਹਿਮਤੀ",
    permissionKicker: "ਇਜਾਜ਼ਤ ਸੁਨੇਹੇ ਤੋਂ ਪਹਿਲਾਂ",
    locatingKicker: "ਲੋਕੇਸ਼ਨ ਮੰਗੀ ਜਾ ਰਹੀ ਹੈ",
    queuedKicker: "ਕਨੈਕਸ਼ਨ ਦੀ ਉਡੀਕ",
    sharedOnceKicker: "ਭੇਜੀ ਗਈ",
    pausedKicker: "ਬੰਦ",
    deniedKicker: "ਇਜਾਜ਼ਤ ਦੀ ਲੋੜ",
    unavailableKicker: "ਲੋਕੇਸ਼ਨ ਉਪਲਬਧ ਨਹੀਂ",
    expiredKicker: "ਮਿਆਦ ਮੁੱਕੀ",
    replacedKicker: "ਲਿੰਕ ਬਦਲਿਆ",
    closedKicker: "ਬੇਨਤੀ ਬੰਦ",
    errorKicker: "ਕਾਰਵਾਈ ਦੀ ਲੋੜ",
    offlineSaveError:
      "ਇਹ ਬ੍ਰਾਊਜ਼ਰ ਆਫਲਾਈਨ ਅੱਪਡੇਟ ਸੰਭਾਲ ਨਹੀਂ ਸਕਿਆ। ਇਹ ਪੰਨਾ ਖੁੱਲ੍ਹਾ ਰੱਖੋ ਅਤੇ ਮੁੜ ਕਨੈਕਟ ਕਰੋ।",
    deliveryError: "ਤੁਹਾਡੀ ਲੋਕੇਸ਼ਨ ਭੇਜੀ ਨਹੀਂ ਜਾ ਸਕੀ। ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    queueSyncError:
      "ਕਤਾਰ ਵਾਲੇ ਅੱਪਡੇਟ ਸਿੰਕ ਨਹੀਂ ਹੋ ਸਕੇ। ਮੁੜ ਕਨੈਕਟ ਕਰਕੇ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    linkOpenError: "ਇਹ ਸੁਰੱਖਿਅਤ ਲੋਕੇਸ਼ਨ ਲਿੰਕ ਖੋਲ੍ਹਿਆ ਨਹੀਂ ਜਾ ਸਕਿਆ।",
    actionSyncError: "ਸ਼ੇਅਰਿੰਗ ਦੀ ਸਥਿਤੀ ਸਿੰਕ ਨਹੀਂ ਹੋ ਸਕੀ। ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    singleNeedsConnection:
      "ਇੱਕ ਵਾਰ ਲੋਕੇਸ਼ਨ ਭੇਜਣ ਲਈ ਇੰਟਰਨੈੱਟ ਚਾਹੀਦਾ ਹੈ। ਮੁੜ ਕਨੈਕਟ ਕਰਕੇ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    invalidTimestampError:
      "ਡਿਵਾਈਸ ਦੇ ਸਮੇਂ ਕਰਕੇ ਲੋਕੇਸ਼ਨ ਸਵੀਕਾਰ ਨਹੀਂ ਹੋਈ। ਘੜੀ ਜਾਂਚੋ ਅਤੇ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    durationHours: (count) => `${count} ਘੰਟੇ`,
    durationMinutes: (count) => `${count} ਮਿੰਟ`,
    updatesDelivered: (count) => `${count} ਅੱਪਡੇਟ ਭੇਜੇ ਗਏ`,
  },
  fr: {
    consent: "Vous décidez quand le partage commence et s’arrête.",
    intro: "Partagez votre position en direct avec",
    disclosure:
      "Locate Now envoie vos coordonnées GPS uniquement avec votre consentement, tant que cette page reste ouverte et que le partage est actif.",
    liveLocationRequest: "DEMANDE DE POSITION EN DIRECT",
    sandboxLocationTest: "TEST DE POSITION DE DÉMONSTRATION",
    testSession: "Session de test",
    secureLinkVerified: "Lien sécurisé vérifié",
    verifiedBusiness: "Entreprise vérifiée",
    verifiedLegalName: "RAISON SOCIALE VÉRIFIÉE",
    assignedTo: "ATTRIBUÉ À",
    vehicleUnit: "CAMION / REMORQUE / UNITÉ",
    jobWorkOrder: "MISSION / ORDRE DE TRAVAIL",
    reasonForLocation: "MOTIF DE LA DEMANDE",
    requestedDuration: "DURÉE DE PARTAGE DEMANDÉE",
    requestedBy: "DEMANDÉ PAR",
    supportPhone: "TÉLÉPHONE D’ASSISTANCE",
    expires: "EXPIRATION DU LIEN",
    loadingTitle: "Ouverture de la demande sécurisée…",
    loadingBody: "Vérification de ce lien de partage de position.",
    readyTitle: "Quand vous êtes prêt.",
    readyBody:
      "Choisissez le partage continu ou envoyez votre position actuelle une seule fois. Rien n’est partagé avant votre confirmation.",
    permissionTitle: "Vérifiez l’autorisation de localisation.",
    permissionContinuousBody:
      "Après avoir continué, le navigateur demandera l’accès à votre position. Choisissez Autoriser et activez la position précise pour partager tant que cette page reste ouverte.",
    permissionOnceBody:
      "Après avoir continué, le navigateur demandera l’accès à votre position. Choisissez Autoriser pour envoyer une position actuelle ; cet appareil s’arrêtera immédiatement après.",
    permissionInstruction:
      "La demande d’autorisation du navigateur apparaît uniquement après l’appui sur le bouton ci-dessous.",
    locatingTitle: "Recherche de votre position précise…",
    locatingBody: "Cela peut prendre quelques secondes, surtout à l’intérieur.",
    sharingTitle: "Votre position en direct est partagée.",
    sharingBody: "Les mises à jour autorisées sont transmises en toute sécurité.",
    queuedTitle: "Les mises à jour sont en attente.",
    queuedBody:
      "Gardez cette page ouverte. Elles seront envoyées dès le retour de la connexion.",
    sharedOnceTitle: "Position actuelle partagée une fois.",
    sharedOnceBody:
      "Cet appareil ne partage plus sa position. La demande de service reste ouverte jusqu’à sa fermeture par l’expéditeur.",
    pausedTitle: "Partage arrêté sur cet appareil.",
    pausedBody:
      "Cet appareil n’envoie aucune position. La demande de service reste ouverte jusqu’à sa fermeture par l’expéditeur.",
    deniedTitle: "L’accès à la position est bloqué.",
    deniedBody:
      "Ouvrez les paramètres du site dans ce navigateur, autorisez la localisation, activez la position précise, puis réessayez.",
    unavailableTitle: "La position est indisponible.",
    unavailableBody:
      "Vérifiez que la localisation de l’appareil est activée, approchez-vous d’une fenêtre ou sortez, puis réessayez.",
    expiredTitle: "Ce lien de position a expiré.",
    expiredBody: "Demandez à l’expéditeur de créer un nouveau lien de position sécurisé.",
    replacedTitle: "Ce lien de position a été remplacé.",
    replacedBody: "Demandez à l’expéditeur le lien de position sécurisé le plus récent.",
    closedTitle: "Cette demande de position est terminée.",
    closedBody: "Ce lien ne permet plus d’envoyer de mises à jour de position.",
    errorTitle: "Nous n’avons pas pu continuer.",
    errorBody: "Vérifiez votre connexion, puis réessayez.",
    start: "Commencer le partage en direct",
    shareOnce: "Partager la position actuelle une fois",
    shareOnceAgain: "Partager à nouveau la position actuelle",
    allowContinuous: "Continuer vers l’autorisation",
    allowOnce: "Autoriser et partager une fois",
    cancel: "Pas maintenant",
    retry: "Réessayer",
    stop: "Arrêter le partage sur cet appareil",
    restart: "Reprendre le partage en direct",
    map: "Ouvrir dans Plans",
    accuracy: "Précision",
    lastUpdate: "Dernière mise à jour",
    speed: "Vitesse",
    foreground: "Gardez cette page ouverte",
    foregroundBody:
      "Le navigateur mobile peut suspendre le GPS si l’écran est verrouillé ou si cette page passe en arrière-plan.",
    secure: "Chiffré pendant le transfert",
    online: "En ligne",
    offline: "Hors ligne",
    language: "Langue",
    homeAria: "Accueil Locate Now",
    loadingKicker: "LIEN SÉCURISÉ",
    readyKicker: "VOTRE CONSENTEMENT",
    permissionKicker: "AVANT LA DEMANDE",
    locatingKicker: "DEMANDE DE POSITION",
    queuedKicker: "EN ATTENTE DE CONNEXION",
    sharedOnceKicker: "TRANSMISE",
    pausedKicker: "ARRÊTÉ",
    deniedKicker: "AUTORISATION REQUISE",
    unavailableKicker: "POSITION INDISPONIBLE",
    expiredKicker: "EXPIRÉ",
    replacedKicker: "LIEN REMPLACÉ",
    closedKicker: "DEMANDE FERMÉE",
    errorKicker: "ACTION REQUISE",
    offlineSaveError:
      "Ce navigateur n’a pas pu enregistrer une mise à jour hors ligne. Gardez cette page ouverte et reconnectez-vous.",
    deliveryError: "Votre position n’a pas pu être transmise. Réessayez.",
    queueSyncError:
      "Les mises à jour en attente n’ont pas pu être synchronisées. Reconnectez-vous, puis réessayez.",
    linkOpenError: "Ce lien de position sécurisé n’a pas pu être ouvert.",
    actionSyncError:
      "L’état du partage n’a pas pu être synchronisé. Réessayez.",
    singleNeedsConnection:
      "L’envoi ponctuel nécessite une connexion internet. Reconnectez-vous, puis réessayez.",
    invalidTimestampError:
      "L’heure de l’appareil a empêché l’acceptation de la position. Vérifiez l’horloge, puis réessayez.",
    durationHours: (count) =>
      `${count} ${count === 1 ? "heure" : "heures"}`,
    durationMinutes: (count) =>
      `${count} ${count === 1 ? "minute" : "minutes"}`,
    updatesDelivered: (count) =>
      `${count} ${count === 1 ? "MISE À JOUR TRANSMISE" : "MISES À JOUR TRANSMISES"}`,
  },
} satisfies Record<TrackingLanguage, TrackingCopy>;

const TRACKING_LOCALES: Record<TrackingLanguage, string> = {
  en: "en-US",
  es: "es-ES",
  hi: "hi-IN",
  pa: "pa-IN",
  fr: "fr-FR",
};

export function isTrackingLanguage(value: string): value is TrackingLanguage {
  return (TRACKING_LANGUAGES as readonly string[]).includes(value);
}

export function detectTrackingLanguage(
  preferredLanguages: readonly string[] | null | undefined,
): TrackingLanguage {
  for (const preference of preferredLanguages ?? []) {
    const baseLanguage = preference.trim().toLowerCase().split(/[-_]/, 1)[0];
    if (isTrackingLanguage(baseLanguage)) return baseLanguage;
  }
  return "en";
}

export function trackingLocale(language: TrackingLanguage) {
  return TRACKING_LOCALES[language];
}

export function trackingApiErrorKey(
  code: string | undefined,
  fallback: TrackingErrorKey,
): TrackingErrorKey {
  return code === "INVALID_TIMESTAMP" ? "invalidTimestampError" : fallback;
}
