# 实拍测试来源

仅供自动测试。素材从以下公开来源直接获取，按 [清单](recordings.json) 逐份校验。测试读取完整原文件，不剪切或修改。打包不会包含视频或抓拍。汇总只保留检查结果。

## 固定机位

[Intel IoT Developer Kit · Sample Videos](https://github.com/intel-iot-devkit/sample-videos/tree/57978890822836f2b4743852f04f62fc511757e4)，Intel 及贡献者，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。

| 文件 | 抽查内容 |
| --- | --- |
| car-detection.mp4 | 双向行驶，同一时刻有两辆车 |
| one-by-one-person-detection.mp4 | 进入、停留、离开 |
| people-detection.mp4 | 单人、两人并行和空场 |
| person-bicycle-car-detection.mp4 | 行人、自行车和汽车同一机位出现 |

固定场景的参考点取自先看画面的目测位置。检查指定类别的目标中心是否在参考时刻前后 0.36 秒、水平相差不超过画宽的 11.6%、竖向相差不超过画高的 19% 的范围内。同时经过的两人或两车需有不同记录。空场检查选定的片内时点是否落入任何入选片段。单个条件的通过不代表整体效果，更不能代替人工复核。

## 城市街景

- [Shibuya Crossing, Tokyo, Japan (video)](https://commons.wikimedia.org/wiki/File:Shibuya_Crossing,_Tokyo,_Japan_(video).webm)，Basile Morin，2019 年，[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。密集人群与镜头缩放，用作压力测试。画面中可能出现大量遮挡。
- [Street traffic](https://commons.wikimedia.org/wiki/File:Street_traffic.webm)，[Editor](https://www.youtube.com/user/Editor)，2011 年，[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)。旧金山街头的卡车、公交车和行人，检查 WebM、时间戳和运动片段。
- [摩托车载客驶离](https://commons.wikimedia.org/wiki/File:A_bike-man(a_motorcycle_rider)_with_his_passenger_climbing_on_and_taking_her_to_her_destination_VP8.webm)，Oreoluwa Adetimehin，2017 年，[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。原片 320 × 240，画面横倒。通过导入界面顺时针旋转 90 度，核对摩托车起步后的分类、位置和竖向回放。只改变软件处理画面的方向，原文件保持不变。

街景测试失败时，GitHub Actions 可保留东京样片前一段的数值记录一天，用来区分模型漏检和移动筛选错误。只接受上方公开原片的固定校验值，记录内只有帧序号、时间、类别、模型分数、框坐标及画面变化比例，不包含画面、音轨、文件路径或应用任务库。

使用上列样片不表示作者或许可方认可本项目。请勿将任何个人录像放入测试素材目录。
