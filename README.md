# Multinode — FLUX.2 Klein for ComfyUI

**Create, edit and compose images with precise control — in one visual workspace.**

Multinode brings ten image workflows into a single ComfyUI node, with a polished interface built around the way you work with images. Paint exactly where you want a change, arrange a composition, build a room in 3D, guide a pose and bring your results straight back into the next edit.

Thousands of hours of development and hands-on work went into the details: how tools behave, how settings carry between modes, how you compare results and how quickly you can find an answer. The core image workflows use **FLUX.2 Klein**, with dedicated models for tasks such as upscaling and background removal.

[README](#multinode--flux2-klein-for-comfyui) · [Release](https://github.com/rmstools/Multinode-Flux2-Klein-for-ComfyUI/releases) · [RU](#русский) · [Install](#installation) · [Установка](#установка)

https://github.com/user-attachments/assets/7016f421-b1e0-4110-8d31-aebafcb6977a

[Installation](#installation) · [First launch](#first-launch) · [Requirements](#requirements) · [Community](https://t.me/rmstools_group)

## Why Multinode

- **Precise work with masks.** Paint the area to change, adjust the mask edge and make local edits while preserving the surrounding image.
- **Editors built into your workspace.** Compose combines images, layers and masks; Room 3D lets you build an interior, place objects and choose the camera before generation. Brush, pose and depth tools are close at hand.
- **A polished, intuitive interface.** Consistent controls, keyboard shortcuts and fullscreen work keep common actions easy to reach. The interface supports **14 languages**.
- **A gallery you can work from.** Browse and compare generations, revisit earlier results, then use **Use** or drag an image into an input to keep editing.
- **Your prompts, your approach.** Start with ready-made cards for common tasks, write your own prompts or save your own cards for later.
- **A quick start with real guidance.** **Install all** downloads the model set into the right folders. The illustrated **Info** guide explains modes, individual controls, editors and shortcuts right inside the node.
- **Useful defaults and hardware guidance.** Models are selected automatically; you can change and keep your preferred choice. Resolution hints help you choose settings for your GPU.
- **A built-in update manager.** Check for Multinode and ComfyUI updates, manage supported installations and choose whether an update uses the new bundled workflows or keeps your custom versions. Git installations remain managed through Git.
- **Fully open source, with editable workflows.** **Open workflow** exposes the graph behind each mode so you can inspect it and adapt it to your work. The source code is available under GPL-3.0-only.
- **A community and direct feedback.** Share results, discuss techniques, suggest improvements and talk to the author in the [RMS community](https://t.me/rmstools_group).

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

Open a terminal in **`ComfyUI/custom_nodes`** and run:

```sh
git clone https://github.com/rmstools/Multinode-Flux2-Klein-for-ComfyUI.git RMS_Multinode
```

Restart ComfyUI and add **Multinode** through node search.

<details>
<summary>If the node does not appear or ComfyUI reports a missing Python library</summary>

A fresh ComfyUI installation may not have Multinode's Python libraries yet. On Windows, close ComfyUI, run **`Install_Dependencies.bat`** in `ComfyUI/custom_nodes/RMS_Multinode`, wait for **SUCCESS**, then start ComfyUI again. **Install all** inside the node downloads models; it does not install Python libraries.

For a different Python layout, run `rms_update/packages.py --install` from the node folder using that ComfyUI installation's Python.

</details>

## First launch

1. Open **Settings → Dependencies** and click **Install all**. Multinode downloads the missing models and LoRAs from its list and puts them into the correct folders. **RMBG is the one exception** — add it manually as described below.
2. Open **Info** and get familiar with the node. Its visual navigation covers the workspace, modes, editor tools, settings and keyboard shortcuts. The guide is complete in English and Russian; some guide content in other languages falls back to English.
3. Choose a mode, write a prompt or use a ready-made card, then click **Generate image**.

**The models are already selected by default.** To use a different model as your default, choose it once in **Generation settings → Models**. Multinode keeps the selection for subsequent work in that workflow.

**RMBG — manual installation:** download `model.safetensors` from the [RMBG-2.0 model page](https://huggingface.co/briaai/RMBG-2.0) after obtaining access and put it in **`ComfyUI/models/RMBG/RMBG-2.0/`**. You can open the destination folder directly from the RMBG entry in **Dependencies**. This model is used for background removal.

## Requirements

The release has been tested on **Windows with NVIDIA GPUs and ComfyUI Portable**. Use a current ComfyUI build: several modes depend on its native model support.

Practical resolution guidance from the author, measured along the **longer edge**:

| GPU memory | Starting point |
| :--- | :--- |
| **4 GB** | 512 px, no reference images, Batch 1. |
| **8 GB** | 1024 px with references, Batch 1. |
| **16 GB** | Comfortable at 1536 px; approach 2048 px more carefully. |
| **More than 16 GB** | More room for larger images, references and batches. |

These are starting points: the model, mode, image size and references all affect memory usage. Multinode shows a hardware-based resolution guide in Settings and uses colour hints in Generation settings.

- **RAM:** 32 GB or more for comfortable work; 64 GB preferred. Around 22 GB is an estimate for 1024 px and below, not a tested minimum. The author's RAM tests used 64 and 128 GB.
- **Disk:** approximately **45–50 GB** for ComfyUI, Python, dependencies and the complete Multinode model set, including LoRAs and RMBG. Around 35 GB of this is model weights. Have roughly **70 GB free before installation** for downloads and extraction. Results, additional models and update backups need separate space.
- Model weights are downloaded separately and are not included in the repository.

## Saving and updates

- Save the **ComfyUI workflow** to keep the node's settings. Keep the source images and other project assets when moving a project.
- Graphs edited through **Open workflow → Save Workflow** are saved in the active ComfyUI profile under `RMS_Multinode/workflows`.
- In the **update manager**, **Use workflows from the update** is on initially. On uses the new bundled graphs and backs up your copies; Off keeps your custom graphs.
- To update a Git installation, close ComfyUI, run **`git pull --ff-only`** from the node folder, then restart ComfyUI.
- Back up your custom prompt cards through **Settings → Cards backup → Export** before clearing browser data or switching browsers.
- Generated images are saved under `ComfyUI/output/Multinode/<mode>/`.

## Community and feedback

[Telegram](https://t.me/rmstools_group) · [GitHub Issues](https://github.com/rmstools/Multinode-Flux2-Klein-for-ComfyUI/issues) · [YouTube](https://www.youtube.com/@rmstools_official) · [Civitai](https://civitai.com/user/RMS_Tools) · [Reddit](https://reddit.com/user/rmstools)

Share your work, ask questions and suggest what you would like to see next. For a bug report, include the mode, what you did, the error message and your ComfyUI/Multinode versions. For update problems, the **Logs** button prepares one `Logs.txt` file you can attach to your report.

## Credits

Created by **RMS Tools**, in collaboration with **GPT-6 Astra**.

## License

Multinode is fully open source. Original code is **GPL-3.0-only**; see [LICENSE](LICENSE), [COPYRIGHT](COPYRIGHT) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Model weights have their own terms: see [MODEL_LICENSES.md](MODEL_LICENSES.md) and the linked model pages.

---

## Русский

**Multinode — FLUX.2 Klein для ComfyUI. Генерация, точное редактирование и композиция в одном рабочем окне.**

Multinode объединяет десять режимов работы с изображениями в одном ноде ComfyUI. Нарисуй маску там, где нужно изменение, собери композицию, построй комнату в 3D, задай позу и сразу используй результат в следующем этапе работы.

За Multinode — тысячи часов разработки и практической работы с изображениями. Это внимание к мелочам: поведению инструментов, переходам между режимами, сохранению настроек, сравнению результатов и подсказкам в нужный момент. Основные режимы работают с **FLUX.2 Klein**; для апскейла, удаления фона и других отдельных задач используются свои модели.

[Установка](#установка) · [Первый запуск](#первый-запуск) · [Требования](#память-и-место-на-диске) · [Сообщество](https://t.me/rmstools_group) · [English](#multinode--flux2-klein-for-comfyui)

### Сильные стороны Multinode

- **Точная работа по маскам.** Выделяй нужную область, настраивай края маски и меняй детали локально, сохраняя окружение.
- **Встроенные редакторы.** В Compose можно собрать композицию из изображений, слоёв и масок. В Room 3D — построить интерьер, расставить объекты и выбрать камеру перед генерацией. Рядом доступны кисти, редактирование позы и работа с глубиной.
- **Стильный и интуитивно понятный интерфейс.** Единые элементы управления, горячие клавиши и полноэкранный режим помогают сосредоточиться на изображении. Интерфейс поддерживает **14 языков**.
- **Удобная галерея генераций.** Просматривай и сравнивай результаты, возвращайся к предыдущим работам и сразу бери изображение в работу кнопкой **Use** или перетаскиванием в загрузчик.
- **Готовые карточки и свои промпты.** Для распространённых задач уже есть карточки. Можно писать собственные промпты и сохранять свои карточки для повторного использования.
- **Быстрый старт и подробный Info.** Кнопка **Install all** скачивает комплект моделей в нужные папки. Иллюстрированная справка внутри нода объясняет режимы, отдельные настройки, инструменты редакторов и горячие клавиши.
- **Продуманные настройки по умолчанию.** Нужные модели выбираются автоматически, свой выбор можно сохранить. Подсказки по разрешению помогают подобрать настройки под видеокарту.
- **Собственный менеджер обновлений.** Проверка версий Multinode и ComfyUI, обновление поддерживаемых установок и выбор между новыми workflow из пакета и своими графами. Установки через Git обслуживаются через Git.
- **Полностью открытый исходный код и доступ к workflow.** **Open workflow** открывает граф каждого режима: его можно изучить и изменить под свою задачу. Исходники доступны под GPL-3.0-only.
- **Тематическое сообщество и связь с автором.** Делись результатами, обсуждай приёмы, предлагай улучшения и задавай вопросы в [сообществе RMS](https://t.me/rmstools_group).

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

Открой терминал **в папке `ComfyUI/custom_nodes`** и выполни:

```sh
git clone https://github.com/rmstools/Multinode-Flux2-Klein-for-ComfyUI.git RMS_Multinode
```

Перезапусти ComfyUI и добавь **Multinode** через поиск нодов.

<details>
<summary>Если нод не появился или ComfyUI сообщает об отсутствующей Python-библиотеке</summary>

На чистой установке ComfyUI могут отсутствовать Python-библиотеки нода. В Windows закрой ComfyUI, запусти **`Install_Dependencies.bat`** из `ComfyUI/custom_nodes/RMS_Multinode`, дождись **SUCCESS** и снова запусти ComfyUI. Кнопка **Install all** внутри нода скачивает модели, а не Python-библиотеки.

Для другой структуры установки запусти `rms_update/packages.py --install` из папки нода через Python именно этой установки ComfyUI.

</details>

### Первый запуск

1. Открой **Настройки → Зависимости** и нажми **Install all / Установить всё**. Multinode скачает недостающие модели и LoRA из своего списка и разложит их по нужным папкам. **Исключение — RMBG:** его нужно добавить вручную, как описано ниже.
2. Зайди в **Info / Информация** и познакомься с нодом. Визуальная навигация подробно объясняет рабочее окно, режимы, инструменты редакторов, настройки и горячие клавиши. Справка полностью доступна на русском и английском; на остальных языках часть материалов остаётся на английском.
3. Выбери режим, напиши промпт или используй готовую карточку и нажми **Generate image / Создать изображение**.

**Нужные модели уже выбраны по умолчанию.** Если хочешь использовать другую модель как основную, достаточно один раз выбрать её в **Generation settings → Models**. Multinode сохранит выбор для дальнейшей работы в этом workflow.

**RMBG — ручная установка:** получи доступ на [странице RMBG-2.0](https://huggingface.co/briaai/RMBG-2.0), скачай `model.safetensors` и положи в **`ComfyUI/models/RMBG/RMBG-2.0/`**. Нужную папку можно открыть кнопкой рядом с RMBG в списке **Зависимости**. Эта модель нужна для удаления фона.

### Память и место на диске

Выпуск проверялся на **Windows, видеокартах NVIDIA и ComfyUI Portable**. Нужен актуальный ComfyUI: некоторые режимы используют встроенную в него поддержку моделей.

Ориентиры автора по видеопамяти; разрешение указано по **длинной стороне**:

| Видеопамять | С чего начать |
| :--- | :--- |
| **4 ГБ** | 512 px, без референсов, Batch 1. |
| **8 ГБ** | 1024 px с референсами, Batch 1. |
| **16 ГБ** | Комфортно в 1536 px; с 2048 px осторожнее. |
| **Больше 16 ГБ** | Больше свободы в разрешении, референсах и батчах. |

Это ориентиры: расход памяти зависит от модели, режима и настроек. Нод показывает подходящее разрешение в настройках и помогает цветными подсказками в Generation settings.

- **ОЗУ:** для комфортной работы 32 ГБ и больше, желательно 64 ГБ. Около 22 ГБ — примерный ориентир для 1024 px и ниже, а не проверенный минимум. Автор тестировал с 64 и 128 ГБ ОЗУ.
- **Диск:** полный комплект ComfyUI, Python, зависимостей, моделей и LoRA занимает примерно **45–50 ГБ**, включая RMBG. Около 35 ГБ из них — веса моделей. Перед установкой желательно иметь **около 70 ГБ свободно** для скачивания и распаковки. Результаты, дополнительные модели и резервные копии требуют отдельного места.
- Веса моделей скачиваются отдельно и в репозиторий не входят.

### Сохранения и обновления

- Сохраняй **workflow ComfyUI**, чтобы сохранить настройки нода. При переносе проекта сохраняй также исходные изображения и остальные ресурсы.
- Графы, изменённые через **Open workflow → Save Workflow**, сохраняются в активном профиле ComfyUI, в `RMS_Multinode/workflows`.
- В **менеджере обновлений** параметр **«Использовать workflow из обновления»** изначально включён. Включён — берутся новые графы из пакета, а свои копии сохраняются в резерв; выключен — остаются твои графы.
- Для обновления Git-установки закрой ComfyUI, выполни **`git pull --ff-only`** в папке нода и снова запусти ComfyUI.
- Перед очисткой браузера или переходом в другой браузер экспортируй свои карточки через **Настройки → Резервная копия карточек**.
- Результаты сохраняются в `ComfyUI/output/Multinode/<mode>/`.

### Сообщество и обратная связь

[Telegram](https://t.me/rmstools_group) · [GitHub Issues](https://github.com/rmstools/Multinode-Flux2-Klein-for-ComfyUI/issues) · [YouTube](https://www.youtube.com/@rmstools_official) · [Civitai](https://civitai.com/user/RMS_Tools) · [Reddit](https://reddit.com/user/rmstools)

Показывай свои работы, задавай вопросы и предлагай, что хотелось бы видеть в следующих версиях. Если нашёл ошибку, укажи режим, последовательность действий, текст ошибки и версии ComfyUI/Multinode. Для проблем с обновлением кнопка **«Логи»** собирает один файл `Logs.txt`, который можно приложить к сообщению.

### Авторы

Автор проекта — **RMS Tools**. Сделано совместно с **GPT-6 Astra**.

### Лицензия

Multinode — полностью открытый проект. Собственный код распространяется под **GPL-3.0-only**: [LICENSE](LICENSE), [COPYRIGHT](COPYRIGHT), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). У моделей собственные условия: [MODEL_LICENSES.md](MODEL_LICENSES.md) и страницы моделей.
