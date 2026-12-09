# 2026-12-09 当前状态核验

被测业务提交：`ba39d13c989d9720d3edcd178699de7e7400dee5`。本记录是AI辅助维护中的本地自测，不是GitLab CI或另一位成员的独立验收。

## 实际执行

在`backend/`中，使用Windows现有CPython 3.12锁定环境，并通过进程级PYTHONPATH加入独立目录中的三项新增锁定Windows wheel（python-pptx 1.0.2、lxml 6.2.1、xlsxwriter 3.3.5）；未修改旧环境。没有把这一方式记为全新环境的冻结安装通过。

```sh
python -B -m pytest -q tests/test_plans_v2.py tests/test_deck_v2.py tests/test_plan_provider.py tests/test_community_backend.py tests/test_projects_v2.py
```

结果：**64 passed、1 failed、1 warning**；真实退出码1。以上命令在执行时另附JUnit输出参数；摘要文件中的命令省略本机解释器绝对路径和JUnit绝对输出位置。实际耗时、失败用例及范围见 [result.json](result.json)，路径脱敏输出见 [pytest-output.txt](pytest-output.txt)。

唯一失败：`test_empty_content_page_is_rejected_without_creating_anything`。规划服务提前返回`needs_input`，旧测试helper仍期待`needs_confirmation`，因此未进入原定的建页拒绝检查。需分别覆盖规划提前拦截和建页防御，不能删除负例或回退保护。

本次规划接线测试用FakePlanProvider注入结果；没有触发真实推理。PR #17的异步接线已经存在，不能再将配置缺失产生的503视为“real分支仍未实现”。

## 其他证据和限制

- 上一业务基线`3f9673aba500d9021ee1ee24aa4a99c2b25482a0`曾完成新会话Mock六页规划、确认、幂等建页、渲染和图片式PPTX的实际HTTP测试；[摘要](prior-mock-http-summary.json)仅保留该版本的合成用例结果，不能转记为本基线实测。
- PR #11和PR #16的历史真实模型证据仍按各自SHA和环境解释，见 [单页记录](../local-model-pr11-20261208/README.md)、[Provider记录](../plan-provider-20261209/README.md)。
- 本轮没有执行完整后端回归、前端测试/构建、浏览器向导、实际模型调用、Linux Docker构建、部署切换或负载验收。
- 现网仅做HTTPS健康接口的只读检查；200/mock不能证明业务提交SHA或全部功能可用。
- Git拉取连接被重置，本次使用干净3f9673a受控文件快照，加上GitHub两提交比较列出的全部4个变更文件构造被测版本；4个文件逐个验证Git blob SHA。业务依赖锁文件未变。

## 公示维护

本轮仅更新README、功能与部署边界、规划/建页文档、成员任务公示、来源追溯和当前导出摘要；不修改业务源码、契约、测试断言或CI规则。

`PUBLICATION.json`保留初始sourceCommit、sourceFileSha256、原有来源署名及调整记录；更新exportFileSha256为当前受控UTF-8文本和字体，补充exportBinaryFileSha256记录PNG/PDF/ZIP。文本按CRLF→LF规范化，二进制逐字节摘要；PUBLICATION.json本身不进入自身摘要。

校验使用现有`scripts/check_snapshot.py`、`scripts/check_contracts.py --strict`，并单独复核二进制摘要。旧快照检查器只验证文本和字体；不修改检查脚本来掩盖差异。实际维护检查见 [maintenance-checks.json](maintenance-checks.json)。

AI用途：读取代码、复现测试、整理证据、更新公开说明和摘要。模型名称unknown；工作耗时null。成员身份与责任沿用组长指定分工，未代填他人work/submit/review或贡献比例。
