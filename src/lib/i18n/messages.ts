import { INDIC_LANGUAGES, type IndicLangCode } from "@/types/case";

export interface LocaleReviewMeta {
  scriptVerified: boolean;
  criticalStringsReviewed: boolean;
  audioVerified: boolean;
  notes: string;
}

const EN_IN_MESSAGES = {
  // PRD §03 Core Capture & Composer Moments
  composerHeading: "What have you been putting off?",
  composerPlaceholder:
    "I owe a client a quote, need to check a broadband bill, and want to practise a call...",
  tryExample: "Try an example",
  sortMyTasks: "Sort my tasks",
  attachFile: "Attach",
  speakButton: "Speak",
  stopRecording: "Stop",
  privateBadge: "Private",

  // PRD §03 High-Consequence Workflow Moments
  splitFound: "I found {count} tasks. Which should we start?",
  clarifyBillAmount: "Is {amount} the whole bill or one charge?",
  handoffReady: "Draft ready. Nothing has been sent.",
  retrySaved: "Your draft is saved. Try the audio again.",
  stillWaiting: "Still waiting for a reply?",

  // Navigation Labels
  navToday: "Today",
  navTasks: "Tasks",
  navSpaces: "Spaces",
  navLibrary: "Library",
  navFollowUps: "Follow-ups",
  navActivity: "Activity",
  navSettings: "Settings",
  navBenchmarks: "Benchmarks",

  // Operating Modes
  modeDoForMe: "Do it for me",
  modeDoWithMe: "Do it with me",
  modeHelpStart: "Help me start",

  // Task States (TaskState union in src/types/task.ts)
  captured: "Captured",
  planning: "Planning",
  working: "Working",
  needs_input: "Needs your input",
  review: "Ready for review",
  action_pending: "Action pending",
  uncertain: "Needs confirmation",
  performed: "Handed off",
  waiting: "Waiting",
  failed: "Needs retry",
  completed: "Completed",
  cancelled: "Cancelled",

  // Empty States (PRD §03 Routes table)
  emptyToday: "What have you been putting off?",
  emptyTasks: "No tasks match these filters.",
  emptyLibrary: "Your drafts will appear here.",
  emptyFollowUps: "No check-ins scheduled.",
  emptySpacesGuest:
    "Tasks start private on this device. Sign in when you want to share a responsibility in a Space.",
} as const;

export type MessageKey = keyof typeof EN_IN_MESSAGES;

export type LocaleCatalog = Record<MessageKey, string>;

export const MESSAGES: Record<IndicLangCode, LocaleCatalog> = {
  "en-IN": EN_IN_MESSAGES,

  "hi-IN": {
    composerHeading: "कौन-सा काम टल रहा है?",
    composerPlaceholder:
      "मुझे क्लाइंट को कोटेशन भेजना है, ब्रॉडबैंड बिल जाँचना है और एक कॉल का अभ्यास करना है...",
    tryExample: "एक उदाहरण देखें",
    sortMyTasks: "मेरे काम व्यवस्थित करें",
    attachFile: "फ़ाइल जोड़ें",
    speakButton: "बोलें",
    stopRecording: "रोकें",
    privateBadge: "निजी",
    splitFound: "मुझे {count} काम मिले। किससे शुरू करें?",
    clarifyBillAmount: "{amount} पूरा बिल है या एक शुल्क?",
    handoffReady: "मसौदा तैयार है। अभी कुछ भेजा नहीं गया है।",
    retrySaved: "मसौदा सहेज लिया गया है। ऑडियो फिर से चलाएँ।",
    stillWaiting: "क्या आप अभी भी जवाब का इंतज़ार कर रहे हैं?",
    navToday: "आज",
    navTasks: "काम",
    navSpaces: "स्पेस",
    navLibrary: "लाइब्रेरी",
    navFollowUps: "फ़ॉलो-अप",
    navActivity: "गतिविधि",
    navSettings: "सेटिंग्स",
    navBenchmarks: "बेंचमार्क",
    modeDoForMe: "मेरे लिए तैयार करें",
    modeDoWithMe: "मेरे साथ करें",
    modeHelpStart: "शुरू करने में मदद करें",
    captured: "दर्ज किया गया",
    planning: "योजना बन रही है",
    working: "तैयारी जारी है",
    needs_input: "आपकी जानकारी चाहिए",
    review: "समीक्षा के लिए तैयार",
    action_pending: "कार्रवाई शेष",
    uncertain: "पुष्टि आवश्यक",
    performed: "सौंपा गया",
    waiting: "प्रतीक्षा में",
    failed: "पुनः प्रयास आवश्यक",
    completed: "पूरा हुआ",
    cancelled: "रद्द किया गया",
    emptyToday: "कौन-सा काम टल रहा है?",
    emptyTasks: "इन फ़िल्टरों से कोई काम मेल नहीं खाता।",
    emptyLibrary: "आपके तैयार मसौदे यहाँ दिखेंगे।",
    emptyFollowUps: "कोई फ़ॉलो-अप निर्धारित नहीं है।",
    emptySpacesGuest:
      "आपके काम निजी रूप से शुरू होते हैं। किसी स्पेस में ज़िम्मेदारी साझा करने के लिए साइन इन करें।",
  },

  "mr-IN": {
    composerHeading: "कोणते काम लांबणीवर पडत आहे?",
    composerPlaceholder:
      "मला ग्राहकाला कोटेशन पाठवायचे आहे, ब्रॉडबँड बिल तपासायचे आहे आणि एका कॉलचा सराव करायचा आहे...",
    tryExample: "उदाहरण वापरून पहा",
    sortMyTasks: "माझी कामे लावा",
    attachFile: "जोडा",
    speakButton: "बोला",
    stopRecording: "थांबवा",
    privateBadge: "खाजगी",
    splitFound: "मला {count} कामे सापडली. कोणत्या कामाने सुरुवात करायची?",
    clarifyBillAmount: "{amount} हे पूर्ण बिल आहे की एकच शुल्क?",
    handoffReady: "मसुदा तयार आहे. अजून काहीही पाठवलेले नाही.",
    retrySaved: "तुमचा मसुदा जतन केला आहे. ऑडिओ पुन्हा प्रयत्न करा.",
    stillWaiting: "अजूनही उत्तराची वाट पाहत आहात का?",
    navToday: "आज",
    navTasks: "कामे",
    navSpaces: "स्पेसेस",
    navLibrary: "लायब्ररी",
    navFollowUps: "पाठपुरावा",
    navActivity: "हालचाल",
    navSettings: "सेटिंग्ज",
    navBenchmarks: "बेंचमार्क",
    modeDoForMe: "माझ्यासाठी तयार करा",
    modeDoWithMe: "माझ्यासोबत करा",
    modeHelpStart: "सुरुवात करण्यास मदत करा",
    captured: "नोंदवलेले",
    planning: "नियोजन सुरू",
    working: "काम सुरू",
    needs_input: "तुमची माहिती हवी आहे",
    review: "तपासणीसाठी तयार",
    action_pending: "कृती प्रलंबित",
    uncertain: "खात्री आवश्यक",
    performed: "सुपूर्द केले",
    waiting: "प्रतीक्षेत",
    failed: "पुन्हा प्रयत्न करा",
    completed: "पूर्ण झाले",
    cancelled: "रद्द केले",
    emptyToday: "कोणते काम लांबणीवर पडत आहे?",
    emptyTasks: "या फिल्टरशी कोणतेही काम जुळत नाही.",
    emptyLibrary: "तुमचे मसुदे येथे दिसतील.",
    emptyFollowUps: "कोणताही पाठपुरावा ठरवलेला नाही.",
    emptySpacesGuest:
      "कामे सुरुवातीला खाजगी राहतात. स्पेसमध्ये जबाबदारी शेअर करण्यासाठी साइन इन करा.",
  },

  "ta-IN": {
    composerHeading: "எந்த வேலையைத் தள்ளிப்போட்டுக் கொண்டிருக்கிறீர்கள்?",
    composerPlaceholder:
      "வாடிக்கையாளருக்கு விலைப்புள்ளி அனுப்ப வேண்டும், பட்டியலைச் சரிபார்க்க வேண்டும், அழைப்பைப் பயிற்சி செய்ய வேண்டும்...",
    tryExample: "ஓர் எடுத்துக்காட்டை முயற்சிக்கவும்",
    sortMyTasks: "என் பணிகளைப் பிரி",
    attachFile: "இணை",
    speakButton: "பேசு",
    stopRecording: "நிறுத்து",
    privateBadge: "தனிப்பட்டது",
    splitFound: "நான் {count} பணிகளைக் கண்டறிந்தேன். எதிலிருந்து தொடங்கலாம்?",
    clarifyBillAmount: "{amount} என்பது முழு கட்டணமா அல்லது ஒரு தனி கட்டணமா?",
    handoffReady: "வரைவு தயாராக உள்ளது. எதுவும் இன்னும் அனுப்பப்படவில்லை.",
    retrySaved: "உங்கள் வரைவு சேமிக்கப்பட்டது. ஆடியோவை மீண்டும் முயற்சிக்கவும்.",
    stillWaiting: "இன்னும் பதிலுக்காகக் காத்திருக்கிறீர்களா?",
    navToday: "இன்று",
    navTasks: "பணிகள்",
    navSpaces: "இடங்கள்",
    navLibrary: "நூலகம்",
    navFollowUps: "பின்தொடர்தல்",
    navActivity: "செயல்பாடு",
    navSettings: "அமைப்புகள்",
    navBenchmarks: "மதிப்பீடுகள்",
    modeDoForMe: "எனக்காகச் செய்",
    modeDoWithMe: "என்னுடன் சேர்ந்து செய்",
    modeHelpStart: "தொடங்க உதவு",
    captured: "பதிவானது",
    planning: "திட்டமிடுகிறது",
    working: "செயல்படுகிறது",
    needs_input: "உங்கள் தகவல் தேவை",
    review: "சரிபார்க்கத் தயார்",
    action_pending: "நடவடிக்கை நிலுவையில்",
    uncertain: "உறுதிப்படுத்தல் தேவை",
    performed: "ஒப்படைக்கப்பட்டது",
    waiting: "காத்திருக்கிறது",
    failed: "மீண்டும் முயற்சி தேவை",
    completed: "முடிந்தது",
    cancelled: "ரத்து செய்யப்பட்டது",
    emptyToday: "எந்த வேலையைத் தள்ளிப்போட்டுக் கொண்டிருக்கிறீர்கள்?",
    emptyTasks: "இந்த வடிகட்டிகளுக்குப் பொருந்தும் பணிகள் இல்லை.",
    emptyLibrary: "உங்கள் வரைவுகள் இங்கே தோன்றும்.",
    emptyFollowUps: "பின்தொடர்தல் எதுவும் திட்டமிடப்படவில்லை.",
    emptySpacesGuest:
      "பணிகள் தனிப்பட்டதாகத் தொடங்கும். பொறுப்பைப் பகிர உள்நுழையவும்.",
  },

  "te-IN": {
    composerHeading: "మీరు ఏ పనిని వాయిదా వేస్తున్నారు?",
    composerPlaceholder:
      "క్లయింట్‌కు కొటేషన్ పంపాలి, బ్రాడ్‌బ్యాండ్ బిల్లు సరిచూడాలి, ఒక కాల్ కోసం ప్రాక్టీస్ చేయాలి...",
    tryExample: "ఒక ఉదాహరణ ప్రయత్నించండి",
    sortMyTasks: "నా పనులను వేరు చేయి",
    attachFile: "జతచేయి",
    speakButton: "మాట్లాడండి",
    stopRecording: "ఆపండి",
    privateBadge: "ప్రైవేట్",
    splitFound: "నాకు {count} పనులు కనిపించాయి. దేనితో ప్రారంభిద్దాం?",
    clarifyBillAmount: "{amount} మొత్తం బిల్లా లేక ఒకే ఛార్జా?",
    handoffReady: "డ్రాఫ్ట్ సిద్ధంగా ఉంది. ఇంకా ఏదీ పంపబడలేదు.",
    retrySaved: "మీ డ్రాఫ్ట్ సేవ్ చేయబడింది. ఆడియోను మళ్లీ ప్రయత్నించండి.",
    stillWaiting: "ఇంకా సమాధానం కోసం ఎదురుచూస్తున్నారా?",
    navToday: "ఈరోజు",
    navTasks: "పనులు",
    navSpaces: "స్పేసెస్",
    navLibrary: "లైబ్రరీ",
    navFollowUps: "ఫాలో-అప్‌లు",
    navActivity: "కార్యకలాపం",
    navSettings: "సెట్టింగ్‌లు",
    navBenchmarks: "బెంచ్‌మార్క్‌లు",
    modeDoForMe: "నా కోసం సిద్ధం చేయి",
    modeDoWithMe: "నాతో కలిసి చేయి",
    modeHelpStart: "ప్రారంభించడానికి సహాయం చేయి",
    captured: "నమోదు చేయబడింది",
    planning: "ప్రణాళిక సిద్ధమవుతోంది",
    working: "పని జరుగుతోంది",
    needs_input: "మీ వివరాలు కావాలి",
    review: "సమీక్షకు సిద్ధం",
    action_pending: "చర్య పెండింగ్‌లో ఉంది",
    uncertain: "నిర్ధారణ అవసరం",
    performed: "అప్పగించబడింది",
    waiting: "వేచి ఉంది",
    failed: "మళ్లీ ప్రయత్నించాలి",
    completed: "పూర్తయింది",
    cancelled: "రద్దు చేయబడింది",
    emptyToday: "మీరు ఏ పనిని వాయిదా వేస్తున్నారు?",
    emptyTasks: "ఈ ఫిల్టర్‌లకు సరిపోయే పనులు లేవు.",
    emptyLibrary: "మీ డ్రాఫ్ట్‌లు ఇక్కడ కనిపిస్తాయి.",
    emptyFollowUps: "ఫాలో-అప్‌లు ఏవీ షెడ్యూల్ చేయలేదు.",
    emptySpacesGuest:
      "పనులు ప్రైవేట్‌గా మొదలవుతాయి. స్పేస్‌లో బాధ్యతను పంచుకోవడానికి సైన్ ఇన్ చేయండి.",
  },

  "kn-IN": {
    composerHeading: "ನೀವು ಯಾವ ಕೆಲಸವನ್ನು ಮುಂದೂಡುತ್ತಿದ್ದೀರಿ?",
    composerPlaceholder:
      "ಕ್ಲೈಂಟ್‌ಗೆ ಕೊಟೇಶನ್ ಕಳುಹಿಸಬೇಕು, ಬ್ರಾಡ್‌ಬ್ಯಾಂಡ್ ಬಿಲ್ ಪರಿಶೀಲಿಸಬೇಕು ಮತ್ತು ಕರೆಯ ಅಭ್ಯಾಸ ಮಾಡಬೇಕು...",
    tryExample: "ಒಂದು ಉದಾಹರಣೆ ನೋಡಿ",
    sortMyTasks: "ನನ್ನ ಕೆಲಸಗಳನ್ನು ವಿಂಗಡಿಸಿ",
    attachFile: "ಲಗತ್ತಿಸಿ",
    speakButton: "ಮಾತನಾಡಿ",
    stopRecording: "ನಿಲ್ಲಿಸಿ",
    privateBadge: "ಖಾಸಗಿ",
    splitFound: "ನನಗೆ {count} ಕೆಲಸಗಳು ಸಿಕ್ಕಿವೆ. ಯಾವುದರಿಂದ ಪ್ರಾರಂಭಿಸೋಣ?",
    clarifyBillAmount: "{amount} ಪೂರ್ತಿ ಬಿಲ್ ಆಗಿದೆಯೇ ಅಥವಾ ಒಂದೇ ಶುಲ್ಕವೇ?",
    handoffReady: "ಕರಡು ಸಿದ್ಧವಾಗಿದೆ. ಇನ್ನೂ ಏನನ್ನೂ ಕಳುಹಿಸಲಾಗಿಲ್ಲ.",
    retrySaved: "ನಿಮ್ಮ ಕರಡು ಉಳಿಸಲಾಗಿದೆ. ಆಡಿಯೋವನ್ನು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    stillWaiting: "ಇನ್ನೂ ಉತ್ತರಕ್ಕಾಗಿ ಕಾಯುತ್ತಿದ್ದೀರಾ?",
    navToday: "ಇಂದು",
    navTasks: "ಕೆಲಸಗಳು",
    navSpaces: "ಸ್ಪೇಸ್‌ಗಳು",
    navLibrary: "ಲೈಬ್ರರಿ",
    navFollowUps: "ಫಾಲೋ-ಅಪ್‌ಗಳು",
    navActivity: "ಚಟುವಟಿಕೆ",
    navSettings: "ಸೆಟ್ಟಿಂಗ್‌ಗಳು",
    navBenchmarks: "ಬೆಂಚ್‌ಮಾರ್ಕ್‌ಗಳು",
    modeDoForMe: "ನನಗಾಗಿ ಮಾಡಿ",
    modeDoWithMe: "ನನ್ನೊಂದಿಗೆ ಮಾಡಿ",
    modeHelpStart: "ಪ್ರಾರಂಭಿಸಲು ಸಹಾಯ ಮಾಡಿ",
    captured: "ದಾಖಲಾಗಿದೆ",
    planning: "ಯೋಜಿಸಲಾಗುತ್ತಿದೆ",
    working: "ಕೆಲಸ ನಡೆಯುತ್ತಿದೆ",
    needs_input: "ನಿಮ್ಮ ಮಾಹಿತಿ ಬೇಕು",
    review: "ಪರಿಶೀಲನೆಗೆ ಸಿದ್ಧ",
    action_pending: "ಕ್ರಮ ಬಾಕಿಯಿದೆ",
    uncertain: "ದೃಢೀಕರಣ ಅಗತ್ಯವಿದೆ",
    performed: "ಹಸ್ತಾಂತರಿಸಲಾಗಿದೆ",
    waiting: "ಕಾಯುತ್ತಿದೆ",
    failed: "ಮರುಪ್ರಯತ್ನ ಬೇಕು",
    completed: "ಪೂರ್ಣಗೊಂಡಿದೆ",
    cancelled: "ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ",
    emptyToday: "ನೀವು ಯಾವ ಕೆಲಸವನ್ನು ಮುಂದೂಡುತ್ತಿದ್ದೀರಿ?",
    emptyTasks: "ಈ ಫಿಲ್ಟರ್‌ಗಳಿಗೆ ಯಾವುದೇ ಕೆಲಸಗಳು ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ.",
    emptyLibrary: "ನಿಮ್ಮ ಕರಡುಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.",
    emptyFollowUps: "ಯಾವುದೇ ಫಾಲೋ-ಅಪ್ ನಿಗದಿಯಾಗಿಲ್ಲ.",
    emptySpacesGuest:
      "ಕೆಲಸಗಳು ಖಾಸಗಿಯಾಗಿ ಪ್ರಾರಂಭವಾಗುತ್ತವೆ. ಸ್ಪೇಸ್‌ನಲ್ಲಿ ಜವಾಬ್ದಾರಿ ಹಂಚಿಕೊಳ್ಳಲು ಸೈನ್ ಇನ್ ಮಾಡಿ.",
  },

  "ml-IN": {
    composerHeading: "ഏത് കാര്യമാണ് നിങ്ങൾ മാറ്റിവെച്ചുകൊണ്ടിരിക്കുന്നത്?",
    composerPlaceholder:
      "ക്ലയന്റിന് ക്വട്ടേഷൻ അയക്കണം, ബ്രോഡ്ബാൻഡ് ബിൽ പരിശോധിക്കണം, ഒരു ഫോൺ സംഭാഷണം പരിശീലിക്കണം...",
    tryExample: "ഒരു ഉദാഹരണം നോക്കൂ",
    sortMyTasks: "എന്റെ ജോലികൾ ക്രമീകരിക്കുക",
    attachFile: "ചേർക്കുക",
    speakButton: "സംസാരിക്കുക",
    stopRecording: "നിർത്തുക",
    privateBadge: "സ്വകാര്യം",
    splitFound: "എനിക്ക് {count} ജോലികൾ കണ്ടെത്താനായി. ഏതിൽ നിന്ന് തുടങ്ങാം?",
    clarifyBillAmount: "{amount} മുഴുവൻ ബില്ലാണോ അതോ ഒരു നിരക്ക് മാത്രമാണോ?",
    handoffReady: "കരട് തയ്യാറാണ്. ഇതുവരെ ഒന്നും അയച്ചിട്ടില്ല.",
    retrySaved: "നിങ്ങളുടെ കരട് സേവ് ചെയ്തിട്ടുണ്ട്. ഓഡിയോ വീണ്ടും ശ്രമിക്കുക.",
    stillWaiting: "മറുപടിക്കായി ഇപ്പോഴും കാത്തിരിക്കുകയാണോ?",
    navToday: "ഇന്ന്",
    navTasks: "ജോലികൾ",
    navSpaces: "സ്പേസുകൾ",
    navLibrary: "ലൈബ്രറി",
    navFollowUps: "തുടർനടപടികൾ",
    navActivity: "പ്രവർത്തനം",
    navSettings: "ക്രമീകരണങ്ങൾ",
    navBenchmarks: "ബെഞ്ച്മാർക്കുകൾ",
    modeDoForMe: "എനിക്കായി തയ്യാറാക്കുക",
    modeDoWithMe: "എന്നോടൊപ്പം ചെയ്യുക",
    modeHelpStart: "തുടങ്ങാൻ സഹായിക്കുക",
    captured: "രേഖപ്പെടുത്തി",
    planning: "ആസൂത്രണം ചെയ്യുന്നു",
    working: "തയ്യാറാക്കുന്നു",
    needs_input: "നിങ്ങളുടെ വിവരം ആവശ്യമാണ്",
    review: "പരിശോധനയ്ക്ക് തയ്യാർ",
    action_pending: "നടപടി ബാക്കിയുണ്ട്",
    uncertain: "സ്ഥിരീകരണം ആവശ്യമാണ്",
    performed: "കൈമാറി",
    waiting: "കാത്തിരിക്കുന്നു",
    failed: "വീണ്ടും ശ്രമിക്കുക",
    completed: "പൂർത്തിയായി",
    cancelled: "റദ്ദാക്കി",
    emptyToday: "ഏത് കാര്യമാണ് നിങ്ങൾ മാറ്റിവെച്ചുകൊണ്ടിരിക്കുന്നത്?",
    emptyTasks: "ഈ ഫിൽട്ടറുകളുമായി പൊരുത്തപ്പെടുന്ന ജോലികളില്ല.",
    emptyLibrary: "നിങ്ങളുടെ കരടുകൾ ഇവിടെ കാണാം.",
    emptyFollowUps: "തുടർനടപടികളൊന്നും നിശ്ചയിച്ചിട്ടില്ല.",
    emptySpacesGuest:
      "ജോലികൾ സ്വകാര്യമായി ആരംഭിക്കുന്നു. സ്പേസിൽ ചുമതല പങ്കിടാൻ സൈൻ ഇൻ ചെയ്യുക.",
  },

  "bn-IN": {
    composerHeading: "কোন কাজটা আপনি ফেলে রাখছেন?",
    composerPlaceholder:
      "ক্লায়েন্টকে কোটেশন পাঠাতে হবে, ব্রডব্যান্ড বিল যাচাই করতে হবে এবং একটি কলের অনুশীলন করতে হবে...",
    tryExample: "একটি উদাহরণ দেখুন",
    sortMyTasks: "আমার কাজগুলো সাজান",
    attachFile: "সংযুক্ত করুন",
    speakButton: "বলুন",
    stopRecording: "থামান",
    privateBadge: "ব্যক্তিগত",
    splitFound: "আমি {count}টি কাজ খুঁজে পেয়েছি। কোনটি দিয়ে শুরু করব?",
    clarifyBillAmount: "{amount} কি পুরো বিল নাকি একটি চার্জ?",
    handoffReady: "খসড়া তৈরি। এখনও কিছু পাঠানো হয়নি।",
    retrySaved: "আপনার খসড়া সংরক্ষিত হয়েছে। অডিওটি আবার চেষ্টা করুন।",
    stillWaiting: "এখনও উত্তরের অপেক্ষায় আছেন?",
    navToday: "আজ",
    navTasks: "কাজসমূহ",
    navSpaces: "স্পেস",
    navLibrary: "লাইব্রেরি",
    navFollowUps: "ফলো-আপ",
    navActivity: "কার্যকলাপ",
    navSettings: "সেটিংস",
    navBenchmarks: "বেঞ্চমার্ক",
    modeDoForMe: "আমার জন্য তৈরি করুন",
    modeDoWithMe: "আমার সাথে করুন",
    modeHelpStart: "শুরু করতে সাহায্য করুন",
    captured: "সংগৃহীত",
    planning: "পরিকল্পনা চলছে",
    working: "কাজ চলছে",
    needs_input: "আপনার তথ্য প্রয়োজন",
    review: "পর্যালোচনার জন্য প্রস্তুত",
    action_pending: "পদক্ষেপ বাকি",
    uncertain: "নিশ্চিতকরণ প্রয়োজন",
    performed: "হস্তান্তরিত",
    waiting: "অপেক্ষমাণ",
    failed: "পুনরায় চেষ্টা প্রয়োজন",
    completed: "সম্পন্ন",
    cancelled: "বাতিল",
    emptyToday: "কোন কাজটা আপনি ফেলে রাখছেন?",
    emptyTasks: "এই ফিল্টারে কোনো কাজ পাওয়া যায়নি।",
    emptyLibrary: "আপনার খসড়াগুলো এখানে দেখা যাবে।",
    emptyFollowUps: "কোনো ফলো-আপ নির্ধারিত নেই।",
    emptySpacesGuest:
      "কাজগুলো ব্যক্তিগতভাবে শুরু হয়। স্পেসে দায়িত্ব ভাগ করে নিতে সাইন ইন করুন।",
  },

  "gu-IN": {
    composerHeading: "કયું કામ તમે મુલતવી રાખી રહ્યા છો?",
    composerPlaceholder:
      "ક્લાયન્ટને ક્વોટેશન મોકલવાનું છે, બ્રોડબેન્ડ બિલ તપાસવાનું છે અને એક કૉલની પ્રેક્ટિસ કરવી છે...",
    tryExample: "એક ઉદાહરણ અજમાવો",
    sortMyTasks: "મારાં કામ ગોઠવો",
    attachFile: "જોડો",
    speakButton: "બોલો",
    stopRecording: "રોકો",
    privateBadge: "ખાનગી",
    splitFound: "મને {count} કામ મળ્યાં. કયા કામથી શરૂઆત કરીએ?",
    clarifyBillAmount: "શું {amount} આખું બિલ છે કે એક જ શુલ્ક?",
    handoffReady: "ડ્રાફ્ટ તૈયાર છે. હજુ સુધી કંઈ મોકલવામાં આવ્યું નથી.",
    retrySaved: "તમારો ડ્રાફ્ટ સાચવવામાં આવ્યો છે. ઑડિયો ફરીથી પ્રયાસ કરો.",
    stillWaiting: "શું હજુ પણ જવાબની રાહ જોઈ રહ્યા છો?",
    navToday: "આજે",
    navTasks: "કામો",
    navSpaces: "સ્પેસ",
    navLibrary: "લાઇબ્રેરી",
    navFollowUps: "ફોલો-અપ",
    navActivity: "પ્રવૃત્તિ",
    navSettings: "સેટિંગ્સ",
    navBenchmarks: "બેન્ચમાર્ક",
    modeDoForMe: "મારા માટે તૈયાર કરો",
    modeDoWithMe: "મારી સાથે કરો",
    modeHelpStart: "શરૂ કરવામાં મદદ કરો",
    captured: "નોંધાયેલું",
    planning: "આયોજન ચાલુ",
    working: "કામ ચાલુ",
    needs_input: "તમારી માહિતી જોઈએ છે",
    review: "સમીક્ષા માટે તૈયાર",
    action_pending: "કાર્યવાહી બાકી",
    uncertain: "પુષ્ટિ જરૂરી",
    performed: "સોંપાયેલું",
    waiting: "રાહ જોવાઈ રહી છે",
    failed: "ફરી પ્રયાસ જરૂરી",
    completed: "પૂર્ણ થયું",
    cancelled: "રદ કર્યું",
    emptyToday: "કયું કામ તમે મુલતવી રાખી રહ્યા છો?",
    emptyTasks: "આ ફિલ્ટર સાથે કોઈ કામ મેળ ખાતું નથી.",
    emptyLibrary: "તમારા ડ્રાફ્ટ અહીં દેખાશે.",
    emptyFollowUps: "કોઈ ફોલો-અપ શેડ્યૂલ કરેલ નથી.",
    emptySpacesGuest:
      "કામો ખાનગી રીતે શરૂ થાય છે. સ્પેસમાં જવાબદારી વહેંચવા માટે સાઇન ઇન કરો.",
  },

  "pa-IN": {
    composerHeading: "ਕਿਹੜਾ ਕੰਮ ਤੁਸੀਂ ਟਾਲ ਰਹੇ ਹੋ?",
    composerPlaceholder:
      "ਕਲਾਇੰਟ ਨੂੰ ਕੋਟੇਸ਼ਨ ਭੇਜਣੀ ਹੈ, ਬ੍ਰੌਡਬੈਂਡ ਬਿੱਲ ਚੈੱਕ ਕਰਨਾ ਹੈ ਅਤੇ ਇੱਕ ਕਾਲ ਦਾ ਅਭਿਆਸ ਕਰਨਾ ਹੈ...",
    tryExample: "ਇੱਕ ਉਦਾਹਰਨ ਦੇਖੋ",
    sortMyTasks: "ਮੇਰੇ ਕੰਮ ਵੰਡੋ",
    attachFile: "ਨੱਥੀ ਕਰੋ",
    speakButton: "ਬੋਲੋ",
    stopRecording: "ਰੋਕੋ",
    privateBadge: "ਨਿੱਜੀ",
    splitFound: "ਮੈਨੂੰ {count} ਕੰਮ ਮਿਲੇ ਹਨ। ਕਿਸ ਤੋਂ ਸ਼ੁਰੂ ਕਰੀਏ?",
    clarifyBillAmount: "ਕੀ {amount} ਪੂਰਾ ਬਿੱਲ ਹੈ ਜਾਂ ਇੱਕ ਚਾਰਜ?",
    handoffReady: "ਖਰੜਾ ਤਿਆਰ ਹੈ। ਅਜੇ ਕੁਝ ਵੀ ਭੇਜਿਆ ਨਹੀਂ ਗਿਆ ਹੈ।",
    retrySaved: "ਤੁਹਾਡਾ ਖਰੜਾ ਸੁਰੱਖਿਅਤ ਹੈ। ਆਡੀਓ ਦੁਬਾਰਾ ਚਲਾਓ।",
    stillWaiting: "ਕੀ ਤੁਸੀਂ ਅਜੇ ਵੀ ਜਵਾਬ ਦੀ ਉਡੀਕ ਕਰ ਰਹੇ ਹੋ?",
    navToday: "ਅੱਜ",
    navTasks: "ਕੰਮ",
    navSpaces: "ਸਪੇਸ",
    navLibrary: "ਲਾਇਬ੍ਰੇਰੀ",
    navFollowUps: "ਫਾਲੋ-ਅੱਪ",
    navActivity: "ਗਤੀਵਿਧੀ",
    navSettings: "ਸੈਟਿੰਗਾਂ",
    navBenchmarks: "ਬੈਂਚਮਾਰਕ",
    modeDoForMe: "ਮੇਰੇ ਲਈ ਤਿਆਰ ਕਰੋ",
    modeDoWithMe: "ਮੇਰੇ ਨਾਲ ਕਰੋ",
    modeHelpStart: "ਸ਼ੁਰੂ ਕਰਨ ਵਿੱਚ ਮਦਦ ਕਰੋ",
    captured: "ਦਰਜ ਕੀਤਾ",
    planning: "ਯੋਜਨਾ ਬਣ ਰਹੀ ਹੈ",
    working: "ਕੰਮ ਜਾਰੀ ਹੈ",
    needs_input: "ਤੁਹਾਡੀ ਜਾਣਕਾਰੀ ਚਾਹੀਦੀ ਹੈ",
    review: "ਸਮੀਖਿਆ ਲਈ ਤਿਆਰ",
    action_pending: "ਕਾਰਵਾਈ ਬਾਕੀ",
    uncertain: "ਪੁਸ਼ਟੀ ਲੋੜੀਂਦੀ ਹੈ",
    performed: "ਸੌਂਪਿਆ ਗਿਆ",
    waiting: "ਉਡੀਕ ਵਿੱਚ",
    failed: "ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ",
    completed: "ਪੂਰਾ ਹੋਇਆ",
    cancelled: "ਰੱਦ ਕੀਤਾ",
    emptyToday: "ਕਿਹੜਾ ਕੰਮ ਤੁਸੀਂ ਟਾਲ ਰਹੇ ਹੋ?",
    emptyTasks: "ਇਹਨਾਂ ਫਿਲਟਰਾਂ ਨਾਲ ਕੋਈ ਕੰਮ ਮੇਲ ਨਹੀਂ ਖਾਂਦਾ।",
    emptyLibrary: "ਤੁਹਾਡੇ ਖਰੜੇ ਇੱਥੇ ਦਿਖਾਈ ਦੇਣਗੇ।",
    emptyFollowUps: "ਕੋਈ ਫਾਲੋ-ਅੱਪ ਤੈਅ ਨਹੀਂ ਹੈ।",
    emptySpacesGuest:
      "ਕੰਮ ਨਿੱਜੀ ਤੌਰ 'ਤੇ ਸ਼ੁਰੂ ਹੁੰਦੇ ਹਨ। ਕਿਸੇ ਸਪੇਸ ਵਿੱਚ ਜ਼ਿੰਮੇਵਾਰੀ ਸਾਂਝੀ ਕਰਨ ਲਈ ਸਾਈਨ ਇਨ ਕਰੋ।",
  },

  "od-IN": {
    composerHeading: "କେଉଁ କାମଟିକୁ ଆପଣ ଘୁଞ୍ଚାଇ ଚାଲିଛନ୍ତି?",
    composerPlaceholder:
      "କ୍ଲାଏଣ୍ଟଙ୍କୁ କୋଟେସନ୍ ପଠାଇବାର ଅଛି, ବ୍ରଡବ୍ୟାଣ୍ଡ ବିଲ୍ ଯାଞ୍ଚ କରିବାର ଅଛି ଏବଂ ଏକ କଲ୍ ଅଭ୍ୟାସ କରିବାର ଅଛି...",
    tryExample: "ଏକ ଉଦାହରଣ ଦେଖନ୍ତୁ",
    sortMyTasks: "ମୋ କାମଗୁଡ଼ିକୁ ସଜାନ୍ତୁ",
    attachFile: "ସଂଲଗ୍ନ କରନ୍ତୁ",
    speakButton: "କୁହନ୍ତୁ",
    stopRecording: "ବନ୍ଦ କରନ୍ତୁ",
    privateBadge: "ବ୍ୟକ୍ତିଗତ",
    splitFound: "ମୋତେ {count}ଟି କାମ ମିଳିଲା। କେଉଁଥିରୁ ଆରମ୍ଭ କରିବା?",
    clarifyBillAmount: "{amount} କ’ଣ ପୂରା ବିଲ୍ ନା ଗୋଟିଏ ଶୁଳ୍କ?",
    handoffReady: "ଚିଠା ପ୍ରସ୍ତୁତ ଅଛି। ଏପର୍ଯ୍ୟନ୍ତ କିଛି ପଠାଯାଇ ନାହିଁ।",
    retrySaved: "ଆପଣଙ୍କ ଚିଠା ସୁରକ୍ଷିତ ଅଛି। ଅଡିଓ ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।",
    stillWaiting: "ଏବେ ବି ଉତ୍ତର ଅପେକ୍ଷାରେ ଅଛନ୍ତି କି?",
    navToday: "ଆଜି",
    navTasks: "କାମଗୁଡ଼ିକ",
    navSpaces: "ସ୍ପେସ୍",
    navLibrary: "ଲାଇବ୍ରେରୀ",
    navFollowUps: "ଫଲୋ-ଅପ୍",
    navActivity: "କାର୍ଯ୍ୟକଳାପ",
    navSettings: "ସେଟିଂସ୍",
    navBenchmarks: "ବେଞ୍ଚମାର୍କ",
    modeDoForMe: "ମୋ ପାଇଁ ପ୍ରସ୍ତୁତ କରନ୍ତୁ",
    modeDoWithMe: "ମୋ ସହିତ କରନ୍ତୁ",
    modeHelpStart: "ଆରମ୍ଭ କରିବାରେ ସାହାଯ୍ୟ କରନ୍ତୁ",
    captured: "ସଂଗୃହୀତ",
    planning: "ଯୋଜନା ଚାଲିଛି",
    working: "କାମ ଚାଲିଛି",
    needs_input: "ଆପଣଙ୍କ ତଥ୍ୟ ଆବଶ୍ୟକ",
    review: "ସମୀକ୍ଷା ପାଇଁ ପ୍ରସ୍ତୁତ",
    action_pending: "କାର୍ଯ୍ୟ ବାକି ଅଛି",
    uncertain: "ନିଶ୍ଚିତକରଣ ଆବଶ୍ୟକ",
    performed: "ହସ୍ତାନ୍ତରିତ",
    waiting: "ଅପେକ୍ଷାରେ",
    failed: "ପୁଣି ଚେଷ୍ଟା ଆବଶ୍ୟକ",
    completed: "ସମ୍ପୂର୍ଣ୍ଣ",
    cancelled: "ବାତିଲ୍",
    emptyToday: "କେଉଁ କାମଟିକୁ ଆପଣ ଘୁଞ୍ଚାଇ ଚାଲିଛନ୍ତି?",
    emptyTasks: "ଏହି ଫିଲ୍ଟର ସହିତ କୌଣସି କାମ ମେଳ ଖାଉନାହିଁ।",
    emptyLibrary: "ଆପଣଙ୍କ ଚିଠାଗୁଡ଼ିକ ଏଠାରେ ଦେଖାଯିବ।",
    emptyFollowUps: "କୌଣସି ଫଲୋ-ଅପ୍ ନିର୍ଦ୍ଧାରିତ ହୋଇନାହିଁ।",
    emptySpacesGuest:
      "କାମଗୁଡ଼ିକ ବ୍ୟକ୍ତିଗତ ଭାବେ ଆରମ୍ଭ ହୁଏ। ସ୍ପେସ୍‌ରେ ଦାୟିତ୍ୱ ବାଣ୍ଟିବାକୁ ସାଇନ୍ ଇନ୍ କରନ୍ତୁ।",
  },
};

export const LOCALE_REVIEW_STATUS: Record<IndicLangCode, LocaleReviewMeta> = {
  "en-IN": {
    scriptVerified: true,
    criticalStringsReviewed: true,
    audioVerified: true,
    notes: "Baseline Indian English copy aligned verbatim with PRD §03 moments.",
  },
  "hi-IN": {
    scriptVerified: true,
    criticalStringsReviewed: true,
    audioVerified: true,
    notes:
      "Devanagari critical strings match PRD §03 speaker-review table; Bulbul v4 Flash MP3 verified (144 KB in eval-snapshot.json).",
  },
  "mr-IN": {
    scriptVerified: true,
    criticalStringsReviewed: true,
    audioVerified: true,
    notes:
      "Devanagari Marathi catalog verified; Mayura + Bulbul v4 Flash MP3 verified (160 KB in eval-snapshot.json).",
  },
  "ta-IN": {
    scriptVerified: true,
    criticalStringsReviewed: true,
    audioVerified: true,
    notes:
      "Tamil native script verified (U+0B80-U+0BFF); Mayura + Bulbul v4 Flash MP3 verified (188 KB in eval-snapshot.json).",
  },
  "te-IN": {
    scriptVerified: true,
    criticalStringsReviewed: true,
    audioVerified: true,
    notes:
      "Telugu native script verified (U+0C00-U+0C7F); Mayura + Bulbul v4 Flash MP3 verified (180 KB in eval-snapshot.json).",
  },
  "kn-IN": {
    scriptVerified: true,
    criticalStringsReviewed: true,
    audioVerified: true,
    notes:
      "Kannada native script verified (U+0C80-U+0CFF); Mayura + Bulbul v4 Flash MP3 verified (176 KB in eval-snapshot.json).",
  },
  "ml-IN": {
    scriptVerified: true,
    criticalStringsReviewed: true,
    audioVerified: true,
    notes:
      "Malayalam native script verified (U+0D00-U+0D7F); Bulbul v4 Flash verified (145 KB in eval-snapshot.json); numeric token guard enforced.",
  },
  "bn-IN": {
    scriptVerified: true,
    criticalStringsReviewed: true,
    audioVerified: true,
    notes:
      "Bengali native script verified (U+0980-U+09FF); Mayura + Bulbul v4 Flash MP3 verified (162 KB in eval-snapshot.json).",
  },
  "gu-IN": {
    scriptVerified: true,
    criticalStringsReviewed: true,
    audioVerified: true,
    notes:
      "Gujarati native script verified (U+0A80-U+0AFF); Mayura + Bulbul v4 Flash MP3 verified (136 KB in eval-snapshot.json).",
  },
  "pa-IN": {
    scriptVerified: true,
    criticalStringsReviewed: true,
    audioVerified: true,
    notes:
      "Gurmukhi Punjabi script verified (U+0A00-U+0A7F); Mayura + Bulbul v4 Flash MP3 verified (126 KB in eval-snapshot.json).",
  },
  "od-IN": {
    scriptVerified: true,
    criticalStringsReviewed: true,
    audioVerified: true,
    notes:
      "Odia native script verified (U+0B00-U+0B7F); adapter maps od-IN <-> or-IN for Dictate; Bulbul v4 Flash MP3 verified (153 KB).",
  },
};

/**
 * Look up a reviewed UI string for `locale` (falling back to `en-IN`) and
 * interpolate `{token}` variables without altering numbers or IDs.
 */
export function t(
  locale: IndicLangCode,
  key: MessageKey,
  vars?: Record<string, string | number>
): string {
  const catalog = MESSAGES[locale] ?? MESSAGES["en-IN"];
  const template = catalog[key] ?? MESSAGES["en-IN"][key];
  if (!vars) {
    return template;
  }

  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (fullMatch, token: string) => {
    if (Object.prototype.hasOwnProperty.call(vars, token)) {
      const value = vars[token];
      return value === undefined || value === null ? fullMatch : String(value);
    }
    return fullMatch;
  });
}

const INDIC_DIGIT_BLOCK_ZEROES: readonly number[] = [
  0x0966, // Devanagari (Hindi, Marathi)
  0x09e6, // Bengali
  0x0a66, // Gurmukhi (Punjabi)
  0x0ae6, // Gujarati
  0x0b66, // Odia
  0x0be6, // Tamil
  0x0c66, // Telugu
  0x0ce6, // Kannada
  0x0d66, // Malayalam
];

function normalizeIndicDigitsToAscii(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    let mapped: string | null = null;
    for (const zeroCode of INDIC_DIGIT_BLOCK_ZEROES) {
      if (code >= zeroCode && code <= zeroCode + 9) {
        mapped = String(code - zeroCode);
        break;
      }
    }
    out += mapped ?? text[i];
  }
  return out;
}

/**
 * Matches structured reference IDs such as INV-MH-2026-0847291, CLM-2026-991,
 * DEMO-8421, UTR-634819204512, VAS-245, POL-99182 without matching normal words.
 */
const STRUCTURED_ID_REGEX =
  /\b(?:(?:INV|CLM|DEMO|UTR|POL|TKT|REF|CASE|ORD|QTE|VAS|TXN|SR|CRN)-[A-Z0-9]+(?:-[A-Z0-9]+)*|[A-Z]{2,10}-(?:[A-Z0-9]+-)*\d[A-Z0-9-]*)\b/g;

function extractStructuredIds(text: string): string[] {
  const matches = text.match(STRUCTURED_ID_REGEX);
  if (!matches) return [];
  return Array.from(new Set(matches));
}

function canonicalizeNumericToken(rawToken: string): string {
  const noCommas = rawToken.replace(/,/g, "");
  if (!noCommas.includes(".")) {
    const strippedLeading = noCommas.replace(/^0+(?=\d)/, "");
    return strippedLeading;
  }
  const [intPartRaw, fracPartRaw = ""] = noCommas.split(".");
  const intPart = intPartRaw.replace(/^0+(?=\d)/, "");
  const fracPart = fracPartRaw.replace(/0+$/, "");
  return fracPart.length > 0 ? `${intPart}.${fracPart}` : intPart;
}

function extractNormalizedNumberCounts(
  text: string,
  idsToExclude: readonly string[]
): Map<string, number> {
  let working = text;
  for (const id of idsToExclude) {
    working = working.split(id).join(" ");
  }
  const asciiDigits = normalizeIndicDigitsToAscii(working);
  const tokens = asciiDigits.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
  const counts = new Map<string, number>();
  for (const token of tokens) {
    const canonical = canonicalizeNumericToken(token);
    counts.set(canonical, (counts.get(canonical) ?? 0) + 1);
  }
  return counts;
}

export interface TranslationFidelityResult {
  valid: boolean;
  preservedNumbers: boolean;
  preservedIds: boolean;
  validScript: boolean;
  warnings: string[];
}

/**
 * Verifies that dynamic localization preserves every numeric figure/amount
 * (across comma groupings and Indic digit blocks), every structured reference ID
 * (`INV-...`, `CLM-...`, `DEMO-...`, `UTR-...`), and renders in the expected native script.
 */
export function verifyTranslationFidelity(
  sourceText: string,
  translatedText: string,
  targetLocale: IndicLangCode
): TranslationFidelityResult {
  const warnings: string[] = [];
  const trimmedSource = sourceText.trim();
  const trimmedTranslated = translatedText.trim();

  if (trimmedSource.length === 0) {
    return {
      valid: trimmedTranslated.length === 0,
      preservedNumbers: true,
      preservedIds: true,
      validScript: true,
      warnings:
        trimmedTranslated.length === 0
          ? []
          : ["Source text was empty, but translation produced unexpected text."],
    };
  }

  if (trimmedTranslated.length === 0) {
    return {
      valid: false,
      preservedNumbers: false,
      preservedIds: false,
      validScript: false,
      warnings: ["Translated text is empty."],
    };
  }

  // 1. Structured ID preservation check (exact token survival)
  const sourceIds = extractStructuredIds(trimmedSource);
  const missingIds = sourceIds.filter((id) => !trimmedTranslated.includes(id));
  const preservedIds = missingIds.length === 0;
  if (!preservedIds) {
    warnings.push(
      `Structured reference IDs altered or missing in translation: ${missingIds.join(", ")}.`
    );
  }

  // 2. Numeric & currency figure preservation check (comma- and Indic-digit-aware)
  const sourceNumberCounts = extractNormalizedNumberCounts(trimmedSource, sourceIds);
  const translatedNumberCounts = extractNormalizedNumberCounts(
    trimmedTranslated,
    sourceIds
  );

  const missingNumbers: string[] = [];
  for (const [numToken, expectedCount] of sourceNumberCounts.entries()) {
    const actualCount = translatedNumberCounts.get(numToken) ?? 0;
    if (actualCount < expectedCount) {
      missingNumbers.push(numToken);
    }
  }
  const preservedNumbers = missingNumbers.length === 0;
  if (!preservedNumbers) {
    warnings.push(
      `Numeric amounts or counts drifted during translation: ${missingNumbers.join(", ")}.`
    );
  }

  // 3. Target script verification
  const localeMeta = INDIC_LANGUAGES.find((item) => item.code === targetLocale);
  const sourceHasAlphabeticLetters = /[A-Za-z\u0900-\u0D7F]/.test(trimmedSource);
  let validScript = true;
  if (sourceHasAlphabeticLetters && localeMeta) {
    validScript = localeMeta.scriptRegex.test(trimmedTranslated);
    if (!validScript) {
      warnings.push(
        `Translated text does not contain expected ${localeMeta.englishName} (${targetLocale}) script characters.`
      );
    }
  }

  return {
    valid: preservedNumbers && preservedIds && validScript,
    preservedNumbers,
    preservedIds,
    validScript,
    warnings,
  };
}
