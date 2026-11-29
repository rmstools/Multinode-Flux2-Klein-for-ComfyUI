# Multinode — FLUX.2 Klein for ComfyUI

**Generate, edit and compose images in one workspace.**

Ten modes in one ComfyUI node: paint masks, arrange layers, build a room in 3D, guide a pose and use the result in your next edit.

A lot of time went into development and hands-on testing, from the main tools to small everyday details. Most modes use **FLUX.2 Klein**; upscaling and background removal use dedicated models.

[README](#multinode--flux2-klein-for-comfyui) · [Release](https://github.com/rmstools/Multinode-Flux2-Klein-for-ComfyUI/releases) · [RU](#русский) · [Install](#installation) · [Установка](#установка) · [Tutorial](https://youtu.be/SMUIZzsc0MQ)

https://github.com/user-attachments/assets/4ea40d96-3d65-479e-b111-f474eda6c89b

## Tutorial / Видеоинструкция

[![Multinode for ComfyUI — COMFYUI MADE SIMPLE](https://img.youtube.com/vi/SMUIZzsc0MQ/maxresdefault.jpg)](https://youtu.be/SMUIZzsc0MQ)

[▶ Watch on YouTube / Смотреть на YouTube](https://youtu.be/SMUIZzsc0MQ)

[Installation](#installation) · [First launch](#first-launch) · [Requirements](#requirements) · [Community](https://t.me/rmstools_group)

## What's inside

- **Masks.** Edit selected areas and adjust the mask edges.
- **Compose and Room 3D.** Arrange layers or build a room before generation.
- **Interface.** Consistent controls, shortcuts, fullscreen and 14 languages.
- **Gallery.** Compare results and bring them back with Use or drag and drop.
- **Prompts.** Ready-made cards, custom prompts and your own saved cards.
- **Info.** Illustrated guidance for modes, tools, settings and shortcuts.
- **Models.** Install all downloads the model set; defaults are selected automatically.
- **Update manager.** Check versions and update supported installations.
- **Open source.** Inspect and edit each mode's workflow and the GPL-3.0-only code.
- **Community.** Share your work and talk to the author in the [RMS group](https://t.me/rmstools_group).

## Ten modes

| Mode | Use it to… |
| :--- | :--- |
| **Text to Image** | Create an image from a prompt. |
| **Image to Image** | Transform a source image with a prompt and references. |
| **Inpaint** | Paint a mask and change the selected area. |
| **Outpaint** | Extend an image beyond its edges. |
| **Compose** | Arrange images and layers, then blend or replace objects. |
| **Paint** | Draw with brushes, shapes, text and layers. |
| **Face Swap** | Replace a face and adjust its mask. |
| **ControlNet** | Guide an image with an editable pose or a depth reference. |
| **Room 3D** | Build a room, arrange objects and choose a camera view. |
| **Upscale** | Increase image resolution with SeedVR2. |

Compose includes two LoRAs we created for this mode. You can learn more about each on its page:

- [**RMSedit**](https://huggingface.co/rmstools/RMSedit-FLUX.2-klein-9B-fill-replace-lora)
- [**RMSharmonize**](https://huggingface.co/rmstools/RMSharmonize-FLUX.2-klein-9B-harmonization-lora)

## Installation

### Recommended — RMS Installer (Windows)

[**RMS Installer**](https://github.com/rmstools/RMS-Installer) is the easiest way to get started, especially if you're new to ComfyUI.

### Alternative — Manual installation via Git

Start with a working ComfyUI installation. **Close ComfyUI before installing the Python libraries.**

On Windows, open **CMD in `ComfyUI/custom_nodes`**: open that folder in File Explorer, type `cmd` in the address bar and press Enter.

**1. Download Multinode:**

```bat
git clone https://github.com/rmstools/Multinode-Flux2-Klein-for-ComfyUI.git RMS_Multinode
```

**2. Install its Python libraries in the same CMD window:**

```bat
call RMS_Multinode\Install_Dependencies.bat
```

Press a key when prompted and wait for **SUCCESS**. The script finds ComfyUI's Portable Python or its local `.venv` / `venv`, installs the libraries and checks their imports. It keeps working OpenCV and ONNX Runtime variants. Internet access is required for downloads.

If you already downloaded Multinode, skip step 1. You can also double-click **`Install_Dependencies.bat`** inside `RMS_Multinode`.

**3. Start ComfyUI and add Multinode through node search.** Then follow **First launch** below to download the models.

**Python libraries and model weights are separate:** the command above installs libraries; **Install all** inside the node downloads models and LoRAs.

<details>
<summary>Other operating systems or a custom Python layout</summary>

Run `rms_update/packages.py --install` from the node folder with the Python executable used by that ComfyUI installation. For example, from the Windows Portable root:

```bat
python_embeded\python.exe ComfyUI\custom_nodes\RMS_Multinode\rms_update\packages.py --install
```

For another layout, use the actual path to ComfyUI's Python. Installing into an unrelated system Python will not install the libraries for ComfyUI.

</details>

## First launch

[**Watch the Multinode tutorial on YouTube**](https://youtu.be/SMUIZzsc0MQ) — a walkthrough of the interface and tools. The video is in Russian; translated subtitles are available in the player settings.

1. Open **Settings → Dependencies** and click **Install all**. Multinode downloads the missing models and LoRAs from its list and puts them into the correct folders. **RMBG is the one exception** — add it manually as described below.
2. Open **Info** and get familiar with the node. Its visual navigation covers the workspace, modes, editor tools, settings and keyboard shortcuts. The guide is complete in English and Russian; some guide content in other languages falls back to English.
3. Choose a mode, write a prompt or use a ready-made card, then click **Generate image**.

**The models are already selected by default.** To use a different model as your default, choose it once in **Generation settings → Models**. Multinode keeps the selection for subsequent work in that workflow.

**RMBG — manual installation:** download `model.safetensors` from the [RMBG-2.0 model page](https://huggingface.co/briaai/RMBG-2.0) after obtaining access and put it in **`ComfyUI/models/RMBG/RMBG-2.0/`**. You can open the destination folder directly from the RMBG entry in **Dependencies**. This model is used for background removal.

## Requirements

The release has been tested on **Windows with NVIDIA GPUs and ComfyUI Portable**. Use a current ComfyUI build: several modes depend on its native model support.

Resolution is measured along the **longer edge**. RAM figures are recommendations:

| GPU memory | RAM | Resolution | Starting settings |
| :--- | :--- | :--- | :--- |
| **4 GB** | About 22 GB* | 512 px | No references, Batch 1. |
| **8 GB** | 32 GB or more | 1024 px | References, Batch 1. |
| **16 GB** | 32 GB or more; 64 preferred | 1536 px | Approach 2048 px carefully. |
| **More than 16 GB** | 64 GB preferred | Depends on the task | More room for references and batches. |

*22 GB is an estimate, not a tested minimum; RAM testing used 64 and 128 GB. Memory use depends on the model and settings. The interface provides resolution guidance for your GPU.

**Disk:** about **45–50 GB** for ComfyUI, Python, dependencies and all listed models and LoRAs, including RMBG (about 35 GB of weights). Allow **70 GB free for installation**, plus space for results, backups and extra models. Weights are downloaded separately.

## Saving and updates

- Save the **ComfyUI workflow** to keep the node's settings. Keep the source images and other project assets when moving a project.
- Graphs edited through **Open workflow → Save Workflow** are saved in the active ComfyUI profile under `RMS_Multinode/workflows`.
- In the **update manager**, **Use workflows from the update** is on initially. On uses the new bundled graphs and backs up your copies; Off keeps your custom graphs.
- In Windows Portable, use the built-in **Update** button for both release ZIPs and official Git clones on `main`. Git history is preserved; custom branches and local code changes are protected from replacement.
- Developers can still close ComfyUI, run **`git pull --ff-only`** from the node folder and restart ComfyUI.
- Back up your custom prompt cards through **Settings → Cards backup → Export** before clearing browser data or switching browsers.
- Generated images are saved under `ComfyUI/output/Multinode/<mode>/`.

## Community and feedback

[Telegram](https://t.me/rmstools_group) · [GitHub Issues](https://github.com/rmstools/Multinode-Flux2-Klein-for-ComfyUI/issues) · [YouTube](https://www.youtube.com/@rmstools_official) · [Civitai](https://civitai.com/user/RMS_Tools) · [Reddit](https://reddit.com/user/rmstools) · [Hugging Face](https://huggingface.co/rmstools)

Share your work, ask questions and suggest what you would like to see next. For a bug report, include the mode, what you did, the error message and your ComfyUI/Multinode versions. For update problems, the **Logs** button prepares one `Logs.txt` file you can attach to your report.

## Credits

Created by **RMS Tools**, in collaboration with **GPT-6 Astra**.

## License

Multinode is fully open source. Original code is **GPL-3.0-only**; see [LICENSE](LICENSE), [COPYRIGHT](COPYRIGHT) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Model weights have their own terms: see [MODEL_LICENSES.md](MODEL_LICENSES.md) and the linked model pages.

---

## Русский

**Генерация, редактирование и композиция в одном рабочем окне.**

Десять режимов в одном ноде ComfyUI: рисуй маски, собирай композиции из слоёв, строй комнату в 3D, задавай позу и используй результат в следующем этапе работы.

На разработку и проверку в реальных задачах ушло много времени — от основных инструментов до повседневных мелочей. Большинство режимов работает с **FLUX.2 Klein**; для апскейла и удаления фона используются отдельные модели.

[Установка](#установка) · [Видеоинструкция](https://youtu.be/SMUIZzsc0MQ) · [Первый запуск](#первый-запуск) · [Требования](#память-и-место-на-диске) · [Сообщество](https://t.me/rmstools_group) · [English](#multinode--flux2-klein-for-comfyui)

### Что внутри

- **Маски.** Редактирование выбранной области и настройка её краёв.
- **Compose и Room 3D.** Сборка композиции из слоёв или комнаты перед генерацией.
- **Интерфейс.** Единые инструменты, хоткеи, полный экран и 14 языков.
- **Галерея.** Сравнение результатов и возврат в работу через Use или перетаскивание.
- **Промпты.** Готовые карточки, свои тексты и сохранение собственных карточек.
- **Info.** Иллюстрированные подсказки по режимам, инструментам и настройкам.
- **Модели.** Install all скачивает комплект, нужные модели выбираются автоматически.
- **Менеджер обновлений.** Проверка версий и обновление поддерживаемых установок.
- **Открытый код.** Доступ к workflow каждого режима и исходникам под GPL-3.0-only.
- **Сообщество.** Работы пользователей и общение с автором в [группе RMS](https://t.me/rmstools_group).

### Десять режимов

| Режим | Для чего |
| :--- | :--- |
| **Text to Image** | Создать изображение по текстовому описанию. |
| **Image to Image** | Изменить исходник с помощью промпта и референсов. |
| **Inpaint** | Нарисовать маску и изменить выделенную область. |
| **Outpaint** | Дорисовать изображение за его границами. |
| **Compose** | Собрать композицию из слоёв, вписать или заменить объекты. |
| **Paint** | Рисовать кистями, работать с фигурами, текстом и слоями. |
| **Face Swap** | Заменить лицо и настроить маску. |
| **ControlNet** | Управлять изображением через редактируемую позу или глубину. |
| **Room 3D** | Собрать комнату, расставить объекты и выбрать ракурс. |
| **Upscale** | Увеличить изображение с помощью SeedVR2. |

В режиме **Compose** используются две наши собственные LoRA. Подробнее познакомиться с ними можно на их страницах:

- [**RMSedit**](https://huggingface.co/rmstools/RMSedit-FLUX.2-klein-9B-fill-replace-lora)
- [**RMSharmonize**](https://huggingface.co/rmstools/RMSharmonize-FLUX.2-klein-9B-harmonization-lora)

### Установка

#### Рекомендуемый способ — RMS Installer (Windows)

[**RMS Installer**](https://github.com/rmstools/RMS-Installer#русский) — самый простой способ быстро начать работу, особенно если ты ещё не знаком с ComfyUI.

#### Альтернативный способ — вручную через Git

Нужна рабочая установка ComfyUI. **Перед установкой Python-библиотек закрой ComfyUI.**

В Windows открой **CMD в папке `ComfyUI/custom_nodes`**: открой эту папку в Проводнике, введи `cmd` в адресной строке и нажми Enter.

**1. Скачай Multinode:**

```bat
git clone https://github.com/rmstools/Multinode-Flux2-Klein-for-ComfyUI.git RMS_Multinode
```

**2. В том же окне CMD установи Python-библиотеки:**

```bat
call RMS_Multinode\Install_Dependencies.bat
```

Нажми любую клавишу, когда скрипт попросит, и дождись **SUCCESS**. Он найдёт Python ComfyUI Portable или локальное окружение `.venv` / `venv`, установит библиотеки и проверит их загрузку. Работающие варианты OpenCV и ONNX Runtime сохранятся. Для скачивания нужен интернет.

Если Multinode уже скачан, пропусти первый шаг. Вместо команды можно дважды нажать **`Install_Dependencies.bat`** внутри папки `RMS_Multinode`.

**3. Запусти ComfyUI и добавь Multinode через поиск нодов.** Затем перейди к разделу **Первый запуск** ниже, чтобы скачать модели.

**Python-библиотеки и веса моделей устанавливаются отдельно:** команда выше ставит библиотеки, а **Install all / Установить всё** внутри нода скачивает модели и LoRA.

<details>
<summary>Другие операционные системы или нестандартное расположение Python</summary>

Запусти `rms_update/packages.py --install` из папки нода через Python именно этой установки ComfyUI. Например, из корня Windows Portable:

```bat
python_embeded\python.exe ComfyUI\custom_nodes\RMS_Multinode\rms_update\packages.py --install
```

Для другой структуры укажи фактический путь к Python ComfyUI. Установка в посторонний системный Python не добавит библиотеки в ComfyUI.

</details>

### Первый запуск

[**Видеоинструкция: «А если всё гораздо проще? Multinode for ComfyUI»**](https://youtu.be/SMUIZzsc0MQ) — знакомство с интерфейсом и инструментами нода.

1. Открой **Настройки → Зависимости** и нажми **Install all / Установить всё**. Multinode скачает недостающие модели и LoRA из своего списка и разложит их по нужным папкам. **Исключение — RMBG:** его нужно добавить вручную, как описано ниже.
2. Зайди в **Info / Информация** и познакомься с нодом. Визуальная навигация подробно объясняет рабочее окно, режимы, инструменты редакторов, настройки и горячие клавиши. Справка полностью доступна на русском и английском; на остальных языках часть материалов остаётся на английском.
3. Выбери режим, напиши промпт или используй готовую карточку и нажми **Generate image / Создать изображение**.

**Нужные модели уже выбраны по умолчанию.** Если хочешь использовать другую модель как основную, достаточно один раз выбрать её в **Generation settings → Models**. Multinode сохранит выбор для дальнейшей работы в этом workflow.

**RMBG — ручная установка:** получи доступ на [странице RMBG-2.0](https://huggingface.co/briaai/RMBG-2.0), скачай `model.safetensors` и положи в **`ComfyUI/models/RMBG/RMBG-2.0/`**. Нужную папку можно открыть кнопкой рядом с RMBG в списке **Зависимости**. Эта модель нужна для удаления фона.

### Память и место на диске

Выпуск проверялся на **Windows, видеокартах NVIDIA и ComfyUI Portable**. Нужен актуальный ComfyUI: некоторые режимы используют встроенную в него поддержку моделей.

Разрешение указано по **длинной стороне**. Объём ОЗУ — рекомендация:

| Видеопамять | ОЗУ | Разрешение | С чего начать |
| :--- | :--- | :--- | :--- |
| **4 ГБ** | Около 22 ГБ* | 512 px | Без референсов, Batch 1. |
| **8 ГБ** | От 32 ГБ | 1024 px | С референсами, Batch 1. |
| **16 ГБ** | От 32 ГБ, лучше 64 | 1536 px | С 2048 px — осторожнее. |
| **Больше 16 ГБ** | Желательно 64 ГБ | По задаче | Больше свободы в референсах и батчах. |

*22 ГБ — оценка, а не проверенный минимум; тесты ОЗУ проводились на 64 и 128 ГБ. Расход памяти зависит от модели и настроек. Интерфейс подсказывает разрешение под твою видеокарту.

**Диск:** примерно **45–50 ГБ** для ComfyUI, Python, зависимостей и всех моделей и LoRA из списка, включая RMBG (около 35 ГБ весов). Для установки желательно **70 ГБ свободно**, плюс место под результаты, бекапы и дополнительные модели. Веса скачиваются отдельно.

### Сохранения и обновления

- Сохраняй **workflow ComfyUI**, чтобы сохранить настройки нода. При переносе проекта сохраняй также исходные изображения и остальные ресурсы.
- Графы, изменённые через **Open workflow → Save Workflow**, сохраняются в активном профиле ComfyUI, в `RMS_Multinode/workflows`.
- В **менеджере обновлений** параметр **«Использовать workflow из обновления»** изначально включён. Включён — берутся новые графы из пакета, а свои копии сохраняются в резерв; выключен — остаются твои графы.
- В Windows Portable обновляй нод встроенной кнопкой **«Обновить»** — она работает и для ZIP, и для официальной Git-копии на ветке `main`. История Git сохраняется; собственные ветки и правки кода защищены от замены.
- Разработчики по-прежнему могут закрыть ComfyUI, выполнить **`git pull --ff-only`** в папке нода и снова запустить ComfyUI.
- Перед очисткой браузера или переходом в другой браузер экспортируй свои карточки через **Настройки → Резервная копия карточек**.
- Результаты сохраняются в `ComfyUI/output/Multinode/<mode>/`.

### Сообщество и обратная связь

[Telegram](https://t.me/rmstools_group) · [GitHub Issues](https://github.com/rmstools/Multinode-Flux2-Klein-for-ComfyUI/issues) · [YouTube](https://www.youtube.com/@rmstools_official) · [Civitai](https://civitai.com/user/RMS_Tools) · [Reddit](https://reddit.com/user/rmstools) · [Hugging Face](https://huggingface.co/rmstools)

Показывай свои работы, задавай вопросы и предлагай, что хотелось бы видеть в следующих версиях. Если нашёл ошибку, укажи режим, последовательность действий, текст ошибки и версии ComfyUI/Multinode. Для проблем с обновлением кнопка **«Логи»** собирает один файл `Logs.txt`, который можно приложить к сообщению.

### Авторы

Автор проекта — **RMS Tools**. Сделано совместно с **GPT-6 Astra**.

### Лицензия

Multinode — полностью открытый проект. Собственный код распространяется под **GPL-3.0-only**: [LICENSE](LICENSE), [COPYRIGHT](COPYRIGHT), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). У моделей собственные условия: [MODEL_LICENSES.md](MODEL_LICENSES.md) и страницы моделей.
