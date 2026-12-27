import subprocess
from core import command, TRAINER, sys, re
import models
import session_training as st


@command("lora export|lora merge|lora scale", "Merge a saved SmolLM2 adapter to GGUF with optional --scale")
def merge(job, scale=1.0):
    if not re.fullmatch("smol-[a-f0-9]{12}", job):
        raise ValueError("Invalid job")
    subprocess.run([sys.executable, "-B", "-X","utf8", str(TRAINER/"training_service.py"),
                    "export", job, "--scale", str(scale)], check=True)


@command("gguf convert|model convert", "Convert the installed, verified base to a new F16 GGUF")
def convert():
    models.verify(st.BASE)
    base, _ = st.load_base()
    dest = models.generated()
    temp = dest.with_suffix(".partial")
    st.export_gguf(base.eval(), temp)
    try:
        if models.gguf_info(temp)["architecture"] != "llama":
            raise ValueError("Invalid conversion")
        temp.rename(dest)
    finally:
        temp.unlink(missing_ok=True)
    return {"model":dest.name}


@command("model unload|gguf unload", "Clear the CLI model override. Local inference exits after each turn")
def unload():
    return models.select("default")


@command("model load|gguf load", "Test-load a model and select it for CLI agent chat")
def load(model):
    models.verify(model)
    return models.select(model)



@command("lora compare", "Compare saved adapter metrics or run one local prompt through both adapters")
def compare(first,second,prompt=None):
    records=[models.adapter(job) for job in (first,second)]
    if prompt is None:
        return records
    if not prompt.strip() or len(prompt)>1024:
        raise ValueError("Expected a short non-empty prompt")
    from peft import PeftModel
    import torch
    base,tokenizer=st.load_base()
    net=PeftModel.from_pretrained(base,st.RUNS/first,adapter_name="first")
    net.load_adapter(st.RUNS/second,adapter_name="second")
    tokens=torch.tensor([st.prompt_ids(tokenizer,prompt)],device=base.device)
    for record,key in zip(records,("first","second")):
        net.set_adapter(key)
        with torch.inference_mode():
            output=net.eval().generate(tokens,attention_mask=torch.ones_like(tokens),max_new_tokens=64,
                                        do_sample=False,pad_token_id=2)
        record["reply"]=tokenizer.decode(output[0,tokens.shape[1]:],skip_special_tokens=True)
    return records
