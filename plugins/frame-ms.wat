(module
  (func (export "analyze") (param f64 f64 f64 f64) (result f64)
    f64.const 1000
    local.get 2
    f64.div))
