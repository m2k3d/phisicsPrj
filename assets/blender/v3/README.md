# Вертикальная установка Blender V3 и V3.1

Модели предназначены для согласования облика виртуальной лаборатории «Стоячие волны на струне». Три вертикальные струны проходят через прорези верхней доски. Широкие наконечники опираются на доску, а грузы подвешиваются непосредственно на нижние крючки. Лоток расположен справа, приборы — слева.

| Версия | Что в сцене | Материалы |
|---|---|---|
| V3 | Верстак, рама с консолями, три струны с подвесами, лоток, грузы и общий корпус частотомера и секундомера | [Модель](laboratory_v3.blend) · [Отчёт и 9 ракурсов](../../../docs/3d-development/laboratory-v3.md) · [248 объектов](../../../docs/3d-development/laboratory-v3-objects.md) |
| V3.1 | На базе V3 собран измерительный вариант B. Три магнитные головки по мотивам Eisco PH0731, трёхканальный предусилитель, осциллограф класса Rigol DHO804, отдельный секундомер и кабели | [Модель](laboratory_v3_1.blend) · [Отчёт и 9 ракурсов](../../../docs/3d-development/laboratory-v3-1.md) · [742 объекта](../../../docs/3d-development/laboratory-v3-1-objects.md) |

**V3.1 подключена к сайту.** В Blender показан статический пример. Осциллограф на сайте отображает сигнал датчика в относительных единицах, а отдельный график смещения — миллиметры.

У каждой учебной шкалы пять положений. [HORIZ](horiz.json) задаёт время от 20 до 1 мс/дел, [VERT](vert.json) задаёт вертикальный масштаб от 1 до 0,05 отн. ед./дел. Углы отсчитываются по часовой стрелке от вертикали. Генератор панели и сайт используют одни и те же файлы шкал. При изменении шкалы пересоберите V3.1 и заново экспортируйте установку.

![V3, общий вид](renders/v3/01_overview.png)

![V3.1, общий вид](renders/v3-1/01_overview.png)

[Датчик крупным планом](renders/v3-1/05_pickup_detail.png) · [Измерительная система V3.1](renders/v3-1/09_measurement_system.png) · [Эскиз частотомера](references/variant-a.svg) · [Эскиз осциллографа](references/variant-b.svg) ([PNG](references/variant-b.png)) · [Крепление датчиков](references/pickup-layout.svg)

## Открытие и воспроизведение

Откройте ссылку на модель в GitHub, скачайте файл через **Download raw file** и откройте его в Blender 5.3 через **File → Open**. Камеры находятся в коллекции `08_STUDIO`. Готовые сцены содержат материалы и надписи в виде сеток, поэтому для просмотра достаточно файла Blender.

Для пересборки клонируйте репозиторий и выполните команды из его корня. Пересборка и вывод проверок идут в отдельную папку. Без `LAB_V3_OUTPUT_DIR` генераторы пишут рядом с сохранёнными моделями.

```sh
export LAB_V3_OUTPUT_DIR="$(mktemp -d)"
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python assets/blender/v3/scripts/build_laboratory_v3.py
blender --background --factory-startup --disable-autoexec "$LAB_V3_OUTPUT_DIR/laboratory_v3.blend" --python-exit-code 1 --python assets/blender/v3/scripts/build_laboratory_v3_1.py
blender --background --factory-startup --disable-autoexec "$LAB_V3_OUTPUT_DIR/laboratory_v3.blend" --python-exit-code 1 --python assets/blender/v3/scripts/verify_laboratory_v3.py -- --glb --inventory "$LAB_V3_OUTPUT_DIR/v3-objects.md"
blender --background --factory-startup --disable-autoexec "$LAB_V3_OUTPUT_DIR/laboratory_v3_1.blend" --python-exit-code 1 --python assets/blender/v3/scripts/verify_laboratory_v3_1.py -- --inventory "$LAB_V3_OUTPUT_DIR/v3-1-objects.md"
blender --background --factory-startup --disable-autoexec "$LAB_V3_OUTPUT_DIR/laboratory_v3_1.blend" --python-exit-code 1 --python assets/blender/v3/scripts/render_laboratory_v3.py -- --view 01_overview
```

В PowerShell вместо строки `export` задайте `$env:LAB_V3_OUTPUT_DIR = Join-Path ([IO.Path]::GetTempPath()) ("lab-v3-" + [guid]::NewGuid())` и в остальных строках используйте `$env:LAB_V3_OUTPUT_DIR`. В Blender можно использовать полный путь к исполняемому файлу, если команда `blender` недоступна в PATH. Скрипты ищут кириллические шрифты в стандартных системных папках. Для воспроизведения исходных надписей используются Arial, Arial Bold и Consolas. При необходимости укажите свои установленные шрифты через `LAB_V3_FONT`, `LAB_V3_BOLD` и `LAB_V3_MONO`. Удалите аргументы `-- --view 01_overview`, чтобы отрисовать все камеры.

## Экспорт для сайта

Из корня репозитория экспортируй сцену и три отдельных груза во временную папку. Затем оптимизируй их в `public/models/` с сохранением имён точек крепления.

```sh
LAB_WEB_EXPORT_DIR="$(mktemp -d)"
blender --background --factory-startup --disable-autoexec \
  assets/blender/v3/laboratory_v3_1.blend --python-exit-code 1 \
  --python assets/blender/v3/scripts/export_laboratory_v3_1.py -- "$LAB_WEB_EXPORT_DIR"
mkdir -p public/models
npx --yes gltfpack@1.3.0 -cc -ce ext -kn -si 0.28 -se 0.0003 -slb -vp 16 \
  -i "$LAB_WEB_EXPORT_DIR/lab-apparatus.glb" -o public/models/lab-apparatus.glb
npx --yes gltfpack@1.3.0 -cc -ce ext -kn \
  -i "$LAB_WEB_EXPORT_DIR/lab-weights.glb" -o public/models/lab-weights.glb
```

При экспорте установки ограничена погрешность упрощения геометрии, чтобы сохранить круглую форму ручек осциллографа. Флаг `-slb` сохраняет контуры букв и цифр на панели, а `-vp 16` повышает точность координат рисок и указателя. Геометрия грузов, включая фаски и кольца, сжимается без упрощения. Крючки экспортируются под узлами `STR_01_HOOK_SEAT`, `STR_02_HOOK_SEAT` и `STR_03_HOOK_SEAT`, чтобы двигаться вместе со струнами и грузом. Для металлов используются изотропные отражения, для акриловых корпусов — альфа-смешивание. Струны, показания и график на экране рисует приложение. Для запуска сайта достаточно файлов GLB из репозитория.

Столешница `BENCH_SURFACE`, коаксиальные кабели `CABLE_COAX_CH_01`–`03`, их штекеры `COAX_*` и концы проводов датчиков `CABLE_PU_*_TAIL_*`, `CABLE_PREAMP_*_TAIL_*` и `LEAD_*` экспортируются отдельно. Приложение накладывает на столешницу текстуру дерева и двигает штекеры вместе с концами кабеля.

## Параметры и проверки

- Рабочий пролёт каждой струны — **300 мм**, диаметры — **0,3 / 0,4 / 0,5 мм**, плотность стали — **7800 кг/м³**, массы — **100 / 200 / 300 г**. Верх закреплён, нижний крючок свободен относительно стойки. Расчётный диапазон частот — **42,18–121,77 Гц**. [Параметры опыта](../../../AGENTS.md)
- V3 проверена на девяти сочетаниях грузов и крючков. Пробный GLB сохраняет три отдельных груза, пролёты по 0,300 м и именованные привязки. [Геометрия и пробный экспорт](../../../docs/3d-development/laboratory-v3.md)
- Оси полюсов V3.1 пересекают оси струн в покое. Для поперечного хода до 23 мм во всех направлениях с учётом раскачивания подвеса консервативный запас до датчиков и их креплений составляет **1,678 мм**, до проводки и соединителей — **17,577 мм**. [Размещение и зазоры](../../../docs/3d-development/laboratory-v3-1.md#размещение-и-направление-измерения)
- Обе сохранённые сцены открылись в Blender 5.3 с заводскими настройками. Предыдущая веб-версия описана в [аудите сайта](../../../docs/3d-development/site-audit.md).

## Дальнейшая работа

Подтвердить на физическом образце размеры и чувствительность головок, монтажные зазоры, уровень сигнала тонкой струны, сетевой фон, усиление, полосу и запись одного щипка.

В [документации вертикальной установки](../../../docs/3d-development/README.md) собраны спецификация, план, контракт GLB, исследования оборудования и ссылки на первоисточники. Эскизы и рендеры изготовлены для проекта. Сторонние фотографии и паспорта представлены ссылками на университеты и изготовителей.
