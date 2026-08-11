(() => {
  "use strict";

  const extensionApi = globalThis.browser || globalThis.chrome;
  const runtimeMessage = (message) => {
    if (globalThis.browser?.runtime) {
      return globalThis.browser.runtime.sendMessage(message).then((response) => {
        if (!response?.ok) {
          throw new Error(response?.error || "请求失败");
        }
        return response.result;
      });
    }
    return new Promise((resolve, reject) => {
      extensionApi.runtime.sendMessage(message, (response) => {
        const error = extensionApi.runtime.lastError;
        if (error) {
          reject(new Error(error.message));
        } else if (!response?.ok) {
          reject(new Error(response?.error || "请求失败"));
        } else {
          resolve(response.result);
        }
      });
    });
  };

  const apiKey = document.querySelector("#api-key");
  const rememberKey = document.querySelector("#remember-key");
  const model = document.querySelector("#model");
  const customModel = document.querySelector("#custom-model");
  const keyStatus = document.querySelector('[data-role="key-status"]');
  const feedback = document.querySelector('[data-role="feedback"]');

  const setFeedback = (message, isError = false) => {
    feedback.textContent = message;
    feedback.style.color = isError ? "#b42318" : "#526176";
  };

  const syncCustomModel = () => {
    const custom = model.value === "custom";
    customModel.hidden = !custom;
    if (custom) {
      customModel.focus();
    }
  };

  const applyConfig = (config) => {
    const known = ["deepseek-chat", "deepseek-reasoner"];
    model.value = known.includes(config.model) ? config.model : "custom";
    customModel.value = known.includes(config.model) ? "" : config.model;
    rememberKey.checked = Boolean(config.rememberKey);
    keyStatus.textContent = config.hasApiKey ? "API Key 已配置" : "尚未配置 API Key";
    syncCustomModel();
  };

  const load = async () => {
    try {
      applyConfig(await runtimeMessage({ type: "ldtf-ai-config:get" }));
    } catch (error) {
      keyStatus.textContent = "无法读取设置";
      setFeedback(error.message, true);
    }
  };

  const save = async (forgetKey = false) => {
    const selectedModel = model.value === "custom" ? customModel.value.trim() : model.value;
    if (!forgetKey && model.value === "custom" && !selectedModel) {
      setFeedback("请填写模型名", true);
      customModel.focus();
      return;
    }
    try {
      setFeedback("正在保存…");
      const config = await runtimeMessage({
        type: "ldtf-ai-config:save",
        payload: {
          model: selectedModel,
          apiKey: apiKey.value.trim(),
          rememberKey: rememberKey.checked,
          forgetKey
        }
      });
      apiKey.value = "";
      applyConfig(config);
      setFeedback(forgetKey ? "API Key 已清除" : "设置已保存");
    } catch (error) {
      setFeedback(error.message || "保存失败", true);
    }
  };

  model.addEventListener("change", syncCustomModel);
  document.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "save") {
      save(false);
    } else if (action === "forget") {
      save(true);
    }
  });
  load();
})();
