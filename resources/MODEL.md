# RF-DETR Nano · COCO

Roboflow, Inc. and contributors. [RF-DETR](https://github.com/roboflow/rf-detr) · [Apache 2.0 许可全文](RF-DETR-LICENSE.txt) · [官方型号说明](https://rfdetr.roboflow.com/latest/learn/run/detection/)

本项目使用 Nano 检测模型。将[官方 COCO 检查点](https://repo.roboflow.com/rfdetr/nano_coco/checkpoint_best_regular.pth)转换为单张 384 × 384、FP32、opset 17 的 ONNX 文件。未使用任何本地视频训练或微调。这里只提供检测权重，不含任务数据。

| 文件 | SHA-256 |
| --- | --- |
| 官方 checkpoint_best_regular.pth | `d8d6b9ee57d4d0ed2b1f305163624712a0532cb7bce0c747317984fc5457440d` |
| [rf-detr-nano.onnx](https://github.com/BA7IEE/OmniFrame/releases/download/models-v1/rf-detr-nano.onnx) | `0e0e43166d9d7b7adab7b1be1127be910e0809f5e49a1ac7b43e58ace3e33649` |

构建前运行 `python scripts/prepare.py model` 自动下载并核验。也可以把已校验的文件放入 `resources/models/`。应用只加载随包提供的模型。

如需复核转换，参考 [export-model.py](../scripts/export-model.py)。原转换环境为 Python 3.12、rfdetr 1.13.2、torch 2.16.0、torchvision 0.29.2、onnx 1.24.0。转换工具版本和平台可能影响二进制结果。仅从可信源获取检查点，核对摘要后再加载。
