# Mesaj Köməkçisi

WhatsApp üçün cavab köməkçisi. Profildən asılı olaraq qiymət suallarına cavab verir, qeydiyyat və sifariş sorğusu toplayır və ya müştərini uyğun proqrama yönəldir, mürəkkəb halı insana ötürür. Meta Cloud API (`/api/webhook`) və YCloud (`/api/ycloud`) ilə qoşulur. Node.js 20.10+ tələb olunur.

## Vəziyyət: demo

| Yoxlanıb | Yoxlanmayıb |
|---|---|
| Avtomatik testlər (`npm test`), saxta AI, Meta, YCloud və Redis cavabları ilə | Real AI modelinin cavab keyfiyyəti |
| İmza yoxlaması, təkrar mesaj, icazəli nömrələr | Meta ilə real qoşulma |
| Qiymət, stok, iş saatı və tutum qaydaları | YCloud və Upstash ilə real qoşulma |

Real müştəriyə verməzdən əvvəl həll edilməli olanlar:

1. **Meta yolunda yaddaş müvəqqətidir.** `/api/webhook` söhbəti server yaddaşında saxlayır. `/api/ycloud` Upstash Redis tələb edir. Bir neçə instansiya eyni müştərinin mesajını paralel emal edə bilər.
2. **Meta yolunda administrator həmin nömrədən yaza bilmir.** Eyni nömrədə tətbiq və bot YCloud Coexistence ilə işləyir.
3. **Təcili hal açar sözlərlə tutulur.** Bu, tibbi triaj deyil və bütün ifadələri tuta bilməz.
4. **Sərbəst cavabın hamısı yoxlanmır.** Server qiymət, sifariş və qeydiyyatı yoxlayır, digər cümlələrin doğruluğu modeldən asılıdır.
5. **Klinika məlumatı** AI provayderinə gedir. Provayderin məlumat siyasətini və müştəri razılığını yoxlayın.
6. **Vercel Hobby** yalnız qeyri-kommersiya istifadəsi üçündür.

## Quraşdırma

Açarları yalnız hostinqin mühit dəyişənlərinə yazın. Repo-ya və söhbətə göndərməyin. Bütün dəyişənlər `.env.example` faylındadır.

### 1. AI açarı
https://console.groq.com/keys → `LLM_API_KEY`. Hesabınızın limitləri: https://console.groq.com/settings/limits

### 2. Meta (düymə adları təxminidir)
1. https://developers.facebook.com/apps/ → приложение «Mesaj Köməkçisi» → WhatsApp → «Настройка API».
2. «Идентификатор номера телефона» → `WA_PHONE_NUMBER_ID`.
3. «Управление списком номеров телефонов»: добавьте номера получателей.
4. «Настройки приложения» → «Основные» → «Секрет приложения» → `WA_APP_SECRET`.
5. Токен доступа → `WA_ACCESS_TOKEN`. Временный токен быстро истекает; постоянный создаётся через системного пользователя: https://business.facebook.com/settings/system-users (права `whatsapp_business_messaging`, `whatsapp_business_management`).
6. `WA_VERIFY_TOKEN` özünüz uydurduğunuz uzun təsadüfi mətndir.

### 3. Vercel
1. https://vercel.com/new ünvanından repo-nu import edin. Hobby planında private repo-ya yalnız Vercel komandasının sahibinin commit-i deploy olunur (https://vercel.com/docs/deployments/troubleshoot-project-collaboration). Başqa müəllif commit edirsə, repo public olmalı və ya Pro plan alınmalıdır.
2. Dəyişənləri əlavə edib yenidən deploy edin.
3. `https://<ünvan>/src/app.js` açılmamalıdır (404).

### 4. Webhook
https://developers.facebook.com/apps/ → приложение → WhatsApp → «Конфигурация»:
- URL обратного вызова: `https://<ünvan>/api/webhook`
- Подтверждение маркера: `WA_VERIFY_TOKEN`
- Подпишитесь на поле `messages`.

## YCloud ilə öz nömrəniz (Coexistence)

WhatsApp Business tətbiqi telefonda qalır, bot eyni nömrədə cavab verir.

1. Söhbət yaddaşı: https://console.upstash.com/redis → Redis bazası → `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.
2. AI açarı: https://console.groq.com/keys
3. YCloud hesabı və nömrənin qoşulması: https://docs.ycloud.com/en/documentation/channels/whatsapp-accounts-management/coexistence/onboard-whatsapp-business-app. Qoşulmadan əvvəl tətbiqdə salamlama və «yoxdayam» avtomatik mesajlarını, Meta Business Agent-i söndürün.
4. Mühit dəyişənləri: `YCLOUD_API_KEY`, `YCLOUD_PHONE_NUMBER`, `BUSINESS_PROFILE=aze-ai`, `LLM_*`, `UPSTASH_*`, `ALLOWED_NUMBERS`, `EXCLUDED_NUMBERS`.
5. YCloud-da webhook: `https://<ünvan>/api/ycloud`, hadisələr `whatsapp.inbound_message.received` və `whatsapp.smb.message.echoes`. Yaranan `whsec_` açarı → `YCLOUD_WEBHOOK_SECRET`, sonra yenidən deploy.
6. Əvvəlcə `ALLOWED_NUMBERS`-ə yalnız sınaq nömrəsi yazın. Yoxlayandan sonra `*`.

Davranış:
- Siz tətbiqdən əllə yazanda bot həmin söhbətdə `OWNER_MUTE_HOURS` qədər susur. Təcili hal mesajı istisnadır.
- `EXCLUDED_NUMBERS`-dəki nömrələrə bot heç vaxt cavab vermir. Nömrəsi gizli (yalnız istifadəçi adı ilə gələn) şəxs bu siyahı ilə tanınmır.
- Linkləri yalnız server profildəki kataloqdan əlavə edir.
- Mesaj mətni YCloud, AI provayderi və Upstash-dan keçir. Söhbət yaddaşı 7 gün saxlanır.

## Administrator
Botun nömrəsinə `ADMIN_NUMBER`-dən yazılır:
- `hesabat`: günün hesabatı
- `davam 99450XXXXXXX`: ötürülmüş müştəriyə bot yenidən cavab verir (əks halda 2 saat susur)

Telegram dəyişənləri boşdursa, bildirişlər WhatsApp ilə administratora gedir. Bu, yalnız administrator son 24 saatda bota yazıbsa çatır.

## Yerli yoxlama
```
npm test
cp .env.example .env
npm run chat
npm run dialogues
```
`dialogues` 10 ssenarini real modellə yoxlayır.

## Profil
Biznes məlumatı `profiles/*.json` fayllarındadır. `klinika`, `butik` və `aksesuar` profillərindəki ad, ünvan və qiymətlər nümunədir. `aze-ai` proqram kataloqudur: yeni proqram `catalog` siyahısına əlavə edilir. `BUSINESS_PROFILE` ilə seçilir; yeni profil `src/profiles.js` faylına əlavə edilməlidir.
